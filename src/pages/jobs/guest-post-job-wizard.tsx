import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Container,
  Droplets,
  FileText,
  Flame,
  Hammer,
  History,
  Layers,
  Loader2,
  MapPin,
  Package,
  Pencil,
  Plus,
  Recycle,
  ShieldAlert,
  Snowflake,
  Trash2,
  Truck,
  Wrench,
} from 'lucide-react';
import {
  createJob,
  getErrorDetail,
  getRegionsMeta,
  getSenderJob,
  getSenderOnboarding,
  getVehicleClassesMeta,
  getWaitPolicyMeta,
  listSenderJobs,
  listSenderSavedAddresses,
  openDocumentContent,
  previewJobRoute,
  recommendVehicle,
  requestPublishJob,
  updateJob,
  uploadAndConfirmDocument,
  type JobSummary,
  type JobRouteEstimate,
} from '@/lib/api';
import { AuLocalityPicker, formatAuLocalityLabel } from '@/components/au-locality-picker';
import { JobRateFloorPanel } from '@/components/job-rate-floor-panel';
import { SenderSavedAddressPicker } from '@/components/sender-saved-address-picker';
import { RouteMap, type MapStopPin } from '@/features/maps';
import { useRateFloorPreview } from '@/lib/use-rate-floor-preview';
import {
  Button,
  ChoiceCheck,
  ChoiceCheckbox,
  CollapsibleSection,
  Field,
  FileInput,
  Notice,
  Select,
  useToast,
} from '@/components/ui';
import { LoadingBlock } from '@/components/status-blocks';
import { cn } from '@/lib/cn';
import { formatDollars } from '@/lib/currency';
import {
  defaultPickupDatetimeLocal,
  fromDatetimeLocalValue,
  isDatetimeLocalNotInPast,
  minDatetimeLocalValue,
  pickupPresetDatetimeLocal,
  toDatetimeLocalValue,
  type PickupTimingPreset,
} from '@/lib/datetime';
import {
  GUEST_CLAIM_QUERY,
  clearGuestJobDraft,
  clearSenderJobDraft,
  loadGuestJobDraft,
  loadSenderJobDraft,
  saveGuestJobDraft,
  saveSenderJobDraft,
} from '@/lib/guest-job-draft';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import {
  getPalletCapacityGuidance,
  isTrailerEquipmentClass,
  SENDER_TRAILER_BODY_OPTIONS,
  type TrailerBodyType,
} from '@/lib/trailer-equipment';
import {
  AU_STATE_OPTIONS,
  CLOX_LOAD_TYPES,
  CLOX_VEHICLE_SPECS,
  SELECTABLE_VEHICLE_SPECS,
  MAX_JOB_CHARGEABLE_WEIGHT_KG,
  MAX_JOB_DEAD_WEIGHT_KG,
  MAX_JOB_HEIGHT_CM,
  MAX_JOB_LENGTH_CM,
  MAX_JOB_WIDTH_CM,
  auPostcodeErrorForState,
  chargeableWeightKg,
  ensureDefaultSubtypesForParents,
  getStateStopDefaults,
  isChargeableOverLimit,
  isValidAuPostcodeForState,
  nextLoadTypeSubtypesOnToggle,
  normalizeLoadTypesSelection,
  optionalPhoneSchema,
  requiredPhoneSchema,
  subtypeParentCode,
} from '@/lib/validation';
import {
  DEFAULT_STOP_WEIGHT_KG,
  LINEHAUL_LOCK_KM,
  buildJobPayload,
  buildStopsFromForm,
  computePalletFootprint,
  formatFacilityLabel,
  formatManeuverabilityLabel,
  formatPickupWhen,
  getSiteAccessVehicleWarnings,
  hydrateStopCoordsFromStops,
  inferJobBodyCode,
  isVehicleClassCompatibleWithLoadTypes,
  makeStopAddressKey,
  normalizeFacility,
  normalizeManeuverability,
  resolveLocalityCached,
  type JobCreateForm,
  type StopCoordsMap,
} from './job-helpers';
import {
  AU_CONTAINER_PRESETS,
  AU_FREIGHT_TILES,
  AU_HEAVY_SUB_OPTIONS,
  AU_PALLET_PRESETS,
  AU_SITE_ACCESS_OPTIONS,
  AU_SITE_LOADING_OPTIONS,
  GUEST_POST_STEPS,
  getQuickSizesForTile,
  resolveActiveFreightTile,
  type EverydayFreightTileId,
  type GuestPostStepId,
} from './au-post-job-catalog';

const MAX_EXTRA_PICKUPS = 2; // 1 primary + 2 extra = 3 pickups max (locked CLOX cap)
const MAX_EXTRA_DROPOFFS = 4;

function showVehicleSubtitle(name: string, subTitle: string): boolean {
  if (!subTitle) return false;
  const n = name.toLowerCase();
  const s = subTitle.toLowerCase();
  if (n.includes(s)) return false;
  if (n.includes('up to') && s.includes('up to')) return false;
  return true;
}

function tileIcon(id: EverydayFreightTileId) {
  switch (id) {
    case 'PALLETS':
      return Layers;
    case 'BOXES_GENERAL':
      return Package;
    case 'REEFER':
      return Snowflake;
    case 'TIMBER':
      return Hammer;
    case 'STEEL':
      return Box;
    case 'HEAVY_GROUP':
      return Wrench;
    case 'CONTAINERS':
      return Container;
    case 'LIQUID':
      return Droplets;
    case 'HIGH_VALUE':
      return ShieldAlert;
    case 'WASTE':
      return Recycle;
  }
}

function buildInitialDefaults(defaultState = 'VIC'): JobCreateForm {
  return {
    poReference: '',
    pricingModel: 'PER_KM',
    distanceKm: undefined,
    pickupAt: defaultPickupDatetimeLocal(defaultState),
    dropoffWindowStart: '',
    dropoffWindowEnd: '',
    pickupAddressLine: '',
    pickupSuburb: '',
    pickupState: defaultState,
    pickupPostcode: '',
    pickupWeightKg: 1000,
    extraPickups: [],
    dropoffAddressLine: '',
    dropoffSuburb: '',
    dropoffState: defaultState,
    dropoffPostcode: '',
    dropoffWeightKg: 1000,
    extraDropoffs: [],
    deadWeightKg: 1000,
    lengthCm: 233,
    widthCm: 116.5,
    heightCm: 120,
    loadDg: false,
    loadTypes: ['GENERAL'],
    loadTypeSubtypes: ['GENERAL:PALLETISED'],
    minVehicleClass: '',
    requiredTrailerBodyType: '',
    requiresMezzanineFloor: false,
    dgDocumentId: null,
    receiverName: '',
    receiverEmail: '',
    receiverPhone: '',
    receiverAltEmail: '',
    receiverAltPhone: '',
    siteManeuverability: 'STANDARD_INDUSTRIAL',
    siteFacility: 'FORKLIFT_REQUIRED',
    requiresSiteInduction: false,
    siteInductionUrl: '',
    dropoffInductionUrl: '',
    siteInductionNotes: '',
    siteInductionMode: 'REQUIRED_AFTER_AWARD',
    siteInductionDeadlineHours: 24,
    siteDisclaimerAccepted: false,
  };
}

export function GuestPostJobWizard() {
  return <PostJobWizard mode="guest" />;
}

export function PostJobWizard({
  mode = 'guest',
  editJobId,
  initialJob,
}: {
  mode?: 'guest' | 'sender' | 'edit';
  editJobId?: string;
  initialJob?: JobSummary;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const isEdit = mode === 'edit' && Boolean(editJobId);
  const formatRouteDuration = (minutes: number): string => {
    const total = Math.max(1, Math.round(minutes));
    if (total < 60) {
      return t('jobs.wizard.routeDurationMins', {
        minutes: total,
        defaultValue: '~{{minutes}} mins',
      });
    }
    const h = Math.floor(total / 60);
    const m = total % 60;
    return m > 0
      ? t('jobs.wizard.routeDurationHoursMins', {
          hours: h,
          minutes: m,
          defaultValue: '~{{hours}}h {{minutes}}m',
        })
      : t('jobs.wizard.routeDurationHours', {
          hours: h,
          defaultValue: '~{{hours}}h',
        });
  };
  const guest = mode === 'guest';
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const cloneFromId = !guest && !isEdit ? searchParams.get('cloneFrom') : null;
  const toast = useToast();
  const role = useAuthStore((s) => s.role);
  const authEmail = useAuthStore((s) => s.email);
  const principalId = useAuthStore((s) => s.principalId);
  const senderDraftScope = (principalId || authEmail || '').trim();

  const [stepId, setStepId] = useState<GuestPostStepId>('what');
  const [farthestStepIdx, setFarthestStepIdx] = useState<number>(() =>
    isEdit ? GUEST_POST_STEPS.length - 1 : 0,
  );
  const [stepError, setStepError] = useState<string | null>(null);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [dgDocFilename, setDgDocFilename] = useState<string | null>(null);
  const [dgUploading, setDgUploading] = useState(false);
  const [repeatingJobId, setRepeatingJobId] = useState<string | null>(null);

  // Branching UI toggles (progressive disclosure)
  const [showSpecialisedTiles, setShowSpecialisedTiles] = useState(false);
  const [showCustomPalletDims, setShowCustomPalletDims] = useState(false);
  const [hasMultiStops, setHasMultiStops] = useState(false);
  const [hasReceivingHours, setHasReceivingHours] = useState(false);
  const [hasSiteInduction, setHasSiteInduction] = useState(false);
  const [showAllTruckClasses, setShowAllTruckClasses] = useState(false);
  const [showRouteMap, setShowRouteMap] = useState(false);

  // Pallet / unit helper state (synced to weight & dims)
  const [selectedPresetId, setSelectedPresetId] = useState<string>('chep');
  const [unitQty, setUnitQty] = useState<number | ''>(2);
  const [unitWeightKg, setUnitWeightKg] = useState<number | ''>(500);
  const [loadingTimeEst, setLoadingTimeEst] = useState<string>('Under 30 mins');
  const [unloadingTimeEst, setUnloadingTimeEst] = useState<string>('Under 30 mins');

  // Route preview & coordinates state
  const [stopCoords, setStopCoords] = useState<StopCoordsMap>({});
  const stopCoordsRef = useRef<StopCoordsMap>({});
  const updateStopCoords = (next: StopCoordsMap | ((prev: StopCoordsMap) => StopCoordsMap)) => {
    setStopCoords((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      stopCoordsRef.current = resolved;
      return resolved;
    });
  };
  const [routeEstimate, setRouteEstimate] = useState<JobRouteEstimate | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routePreviewStops, setRoutePreviewStops] = useState<MapStopPin[]>([]);
  const pricingManuallySelectedRef = useRef(false);
  const vehicleManuallySelectedRef = useRef(false);
  const hydratedRef = useRef(false);
  const hydratedCloneIdRef = useRef<string | null>(null);

  const cloneSourceQuery = useQuery({
    queryKey: ['sender', 'job', cloneFromId],
    queryFn: () => getSenderJob(cloneFromId!),
    enabled: Boolean(cloneFromId) && role === AppRole.SENDER,
  });

  const senderOnboarding = useQuery({
    queryKey: ['sender', 'onboarding'],
    queryFn: getSenderOnboarding,
    enabled: !guest && role === AppRole.SENDER,
  });
  const savedAddressesQuery = useQuery({
    queryKey: ['sender', 'saved-addresses'],
    queryFn: listSenderSavedAddresses,
    enabled: !guest && role === AppRole.SENDER,
    staleTime: 30_000,
  });
  const recentJobsQuery = useQuery({
    queryKey: ['sender', 'jobs', 'recent-for-repeat'],
    queryFn: listSenderJobs,
    enabled: !guest && !isEdit && role === AppRole.SENDER,
    staleTime: 30_000,
  });
  const savedAddresses = savedAddressesQuery.data?.items ?? [];
  const recentJobs = useMemo(
    () => (recentJobsQuery.data ?? []).slice(0, 4),
    [recentJobsQuery.data],
  );
  const senderCompanyId = senderOnboarding.data?.company.id;

  const regionsMeta = useQuery({
    queryKey: ['jobs', 'meta', 'regions'],
    queryFn: getRegionsMeta,
    staleTime: 60_000,
  });
  const waitPolicyMeta = useQuery({
    queryKey: ['jobs', 'meta', 'wait-policy'],
    queryFn: getWaitPolicyMeta,
    staleTime: 60_000,
  });
  const vehicleMeta = useQuery({
    queryKey: ['jobs', 'meta', 'vehicle-classes'],
    queryFn: getVehicleClassesMeta,
    staleTime: 60_000,
  });

  const enabledStateCodes = useMemo(() => {
    const codes = regionsMeta.data?.enabledCodes;
    return codes && codes.length > 0 ? new Set(codes) : null;
  }, [regionsMeta.data?.enabledCodes]);

  const defaultState = regionsMeta.data?.enabledCodes?.[0] || 'VIC';

  const form = useForm<JobCreateForm>({
    defaultValues: buildInitialDefaults(defaultState),
    mode: 'onBlur',
  });

  const extraPickupsArray = useFieldArray({ control: form.control, name: 'extraPickups' });
  const extraDropoffsArray = useFieldArray({ control: form.control, name: 'extraDropoffs' });

  // Watched form values
  const loadTypes = form.watch('loadTypes') ?? ['GENERAL'];
  const loadTypeSubtypes = form.watch('loadTypeSubtypes') ?? ['GENERAL:PALLETISED'];
  const pickupWeightKg = form.watch('pickupWeightKg');
  const lengthCm = form.watch('lengthCm');
  const widthCm = form.watch('widthCm');
  const heightCm = form.watch('heightCm');
  const pickupAddressLine = form.watch('pickupAddressLine');
  const pickupSuburb = form.watch('pickupSuburb');
  const pickupState = form.watch('pickupState') || defaultState;
  const pickupPostcode = form.watch('pickupPostcode');
  const dropoffAddressLine = form.watch('dropoffAddressLine');
  const dropoffSuburb = form.watch('dropoffSuburb');
  const dropoffState = form.watch('dropoffState') || defaultState;
  const dropoffPostcode = form.watch('dropoffPostcode');
  const extraPickups = form.watch('extraPickups') ?? [];
  const extraDropoffs = form.watch('extraDropoffs') ?? [];
  const pickupAt = form.watch('pickupAt');
  const dropoffWindowStart = form.watch('dropoffWindowStart');
  const dropoffWindowEnd = form.watch('dropoffWindowEnd');
  const siteManeuverability = form.watch('siteManeuverability');
  const siteFacility = form.watch('siteFacility');
  const pricingModel = form.watch('pricingModel');
  const minVehicleClass = form.watch('minVehicleClass');
  const requiredTrailerBodyType = form.watch('requiredTrailerBodyType') ?? '';
  const requiresMezzanineFloor = Boolean(form.watch('requiresMezzanineFloor'));
  const receiverName = form.watch('receiverName');
  const receiverEmail = form.watch('receiverEmail');
  const receiverPhone = form.watch('receiverPhone');
  const siteDisclaimerAccepted = form.watch('siteDisclaimerAccepted');

  const activeNonDgParent = useMemo(
    () => loadTypes.find((c) => c !== 'DG') ?? 'GENERAL',
    [loadTypes],
  );
  const hasDg = loadTypes.includes('DG');
  const activeTileId = useMemo(
    () => resolveActiveFreightTile(loadTypes, loadTypeSubtypes),
    [loadTypes, loadTypeSubtypes],
  );
  const isPalletMode = activeTileId === 'PALLETS';
  const isContainerMode = activeTileId === 'CONTAINERS';

  const currentStepIndex = GUEST_POST_STEPS.findIndex((s) => s.id === stepId);
  const currentStepMeta = GUEST_POST_STEPS[currentStepIndex] ?? GUEST_POST_STEPS[0]!;

  const dgDocumentId = form.watch('dgDocumentId');

  const buildValuesFromJobDetail = (
    src: JobSummary,
    opts: { keepPickupAt: boolean; keepPoReference: boolean },
  ) => {
    const pickups = (src.stops ?? []).filter((s) => s.stopType === 'PICKUP');
    const dropoffs = (src.stops ?? []).filter((s) => s.stopType === 'DROPOFF');
    const p0 = pickups[0];
    const d0 = dropoffs[0];
    const pState = p0?.state?.trim() || defaultState;
    const dState = d0?.state?.trim() || pState;
    const weight =
      src.deadWeightKg && src.deadWeightKg > 0 ? src.deadWeightKg : DEFAULT_STOP_WEIGHT_KG;
    const normTypes = normalizeLoadTypesSelection(
      src.loadTypes?.length ? src.loadTypes : src.requiresDg ? ['GENERAL', 'DG'] : ['GENERAL'],
    );
    const normSubs = ensureDefaultSubtypesForParents(normTypes, src.loadTypeSubtypes ?? []);
    const resolvedPickupAt =
      opts.keepPickupAt && src.pickupAt
        ? toDatetimeLocalValue(src.pickupAt, pState) || defaultPickupDatetimeLocal(pState)
        : defaultPickupDatetimeLocal(pState);
    const nextValues: JobCreateForm = {
      ...buildInitialDefaults(pState),
      poReference: opts.keepPoReference ? (src.poReference ?? '') : '',
      pricingModel: src.pricingModel === 'HOURLY' ? 'HOURLY' : 'PER_KM',
      pickupAt: resolvedPickupAt,
      dropoffWindowStart: src.dropoffWindowStart ?? '',
      dropoffWindowEnd: src.dropoffWindowEnd ?? '',
      pickupAddressLine: p0?.addressLine ?? '',
      pickupSuburb: p0?.suburb ?? '',
      pickupState: pState,
      pickupPostcode: p0?.postcode ?? '',
      pickupWeightKg: weight,
      extraPickups: pickups.slice(1).map((s) => ({
        addressLine: s.addressLine ?? '',
        suburb: s.suburb ?? '',
        state: s.state ?? pState,
        postcode: s.postcode ?? '',
      })),
      dropoffAddressLine: d0?.addressLine ?? '',
      dropoffSuburb: d0?.suburb ?? '',
      dropoffState: dState,
      dropoffPostcode: d0?.postcode ?? '',
      dropoffWeightKg: weight,
      extraDropoffs: dropoffs.slice(1).map((s) => ({
        addressLine: s.addressLine ?? '',
        suburb: s.suburb ?? '',
        state: s.state ?? dState,
        postcode: s.postcode ?? '',
        receiverName: s.receiverName ?? '',
        receiverEmail: s.receiverEmail ?? '',
      })),
      deadWeightKg: weight,
      lengthCm: src.lengthCm ?? 116.5,
      widthCm: src.widthCm ?? 116.5,
      heightCm: src.heightCm ?? 120,
      loadTypes: normTypes,
      loadTypeSubtypes: normSubs,
      loadDg: normTypes.includes('DG'),
      dgDocumentId: src.dgDocumentId ?? null,
      minVehicleClass: src.minVehicleClass ?? '',
      requiredTrailerBodyType: (src.requiredTrailerBodyType ?? '') as '' | TrailerBodyType,
      requiresMezzanineFloor: Boolean(src.requiresMezzanineFloor),
      receiverName: src.receiverName ?? '',
      receiverEmail: src.receiverEmail ?? '',
      receiverPhone: src.receiverPhone ?? '',
      receiverAltEmail: src.receiverAltEmail ?? '',
      receiverAltPhone: src.receiverAltPhone ?? '',
      siteManeuverability: normalizeManeuverability(src.siteManeuverability),
      siteFacility: normalizeFacility(src.siteFacility),
      requiresSiteInduction: Boolean(src.requiresSiteInduction || src.siteInductionUrl),
      siteInductionUrl: src.siteInductionUrl ?? '',
      dropoffInductionUrl:
        dropoffs[0]?.siteInductionUrl && dropoffs[0].siteInductionUrl !== src.siteInductionUrl
          ? dropoffs[0].siteInductionUrl
          : '',
      siteInductionNotes: src.siteInductionNotes ?? '',
      siteInductionMode:
        (src.siteInductionMode as JobCreateForm['siteInductionMode']) ?? 'REQUIRED_AFTER_AWARD',
      siteInductionDeadlineHours: src.siteInductionDeadlineHours ?? 24,
      siteDisclaimerAccepted: opts.keepPickupAt ? true : false,
    };
    return { nextValues, pickups, dropoffs, pState, dState };
  };

  const applyJobDetailToWizard = (
    src: JobSummary,
    opts: { keepPickupAt: boolean; keepPoReference: boolean },
  ) => {
    const { nextValues, pickups, dropoffs, pState, dState } = buildValuesFromJobDetail(src, opts);
    form.reset(nextValues);
    updateStopCoords(hydrateStopCoordsFromStops(pickups, dropoffs, pState, dState));
    setHasMultiStops(pickups.length > 1 || dropoffs.length > 1);
    setHasReceivingHours(Boolean(src.dropoffWindowStart || src.dropoffWindowEnd));
    setHasSiteInduction(
      Boolean(
        src.requiresSiteInduction || src.siteInductionUrl || nextValues.dropoffInductionUrl,
      ),
    );
    setDgDocFilename(src.dgDocumentFilename ?? null);
    const tile = resolveActiveFreightTile(nextValues.loadTypes, nextValues.loadTypeSubtypes);
    setShowSpecialisedTiles(
      AU_FREIGHT_TILES.some((t) => t.id === tile && t.tier === 'specialised'),
    );
    const matchesPreset = AU_PALLET_PRESETS.some(
      (p) =>
        p.lengthCm === nextValues.lengthCm &&
        p.widthCm === nextValues.widthCm &&
        p.heightCm === nextValues.heightCm,
    );
    setShowCustomPalletDims(!matchesPreset);
    if (nextValues.deadWeightKg % 500 === 0 && nextValues.deadWeightKg / 500 <= 30) {
      setUnitQty(nextValues.deadWeightKg / 500);
      setUnitWeightKg(500);
    } else {
      setUnitQty(1);
      setUnitWeightKg(nextValues.deadWeightKg);
    }
    pricingManuallySelectedRef.current = true;
    vehicleManuallySelectedRef.current = Boolean(
      src.minVehicleClass &&
        src.recommendedVehicleClass &&
        src.minVehicleClass.toUpperCase() !== src.recommendedVehicleClass.toUpperCase(),
    );
    setFarthestStepIdx(GUEST_POST_STEPS.length - 1);
  };

  // Hydrate existing job in edit mode (never touches localStorage draft)
  useEffect(() => {
    if (!isEdit || !initialJob || hydratedRef.current) return;
    hydratedRef.current = true;
    applyJobDetailToWizard(initialJob, { keepPickupAt: true, keepPoReference: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate once per edit mount
  }, [isEdit, initialJob]);

  // Hydrate cloned job when opened via Book again / Repost (?cloneFrom=<jobId>)
  useEffect(() => {
    if (!cloneFromId || !cloneSourceQuery.data || hydratedCloneIdRef.current === cloneFromId) return;
    hydratedCloneIdRef.current = cloneFromId;
    hydratedRef.current = true;
    applyJobDetailToWizard(cloneSourceQuery.data, {
      keepPickupAt: false,
      keepPoReference: false,
    });
    setStepId('review');
    toast.success(
      t('jobs.wizard.toastRepeatLoaded', {
        defaultValue: 'Loaded details from your past job — check pickup time and post.',
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional one-shot clone hydrate
  }, [cloneFromId, cloneSourceQuery.data]);

  // Hydrate saved browser draft on mount (create / guest modes only).
  // When a brand-new sender finishes registering from `/post-job`, `claimGuestDraft=1`
  // arrives here so the new 8-step wizard claims their guest draft directly instead
  // of falling back to the legacy single-page form.
  const isClaimingGuestDraft =
    !isEdit && !guest && searchParams.get(GUEST_CLAIM_QUERY) === '1';

  useEffect(() => {
    if (isEdit || cloneFromId || hydratedRef.current) return;
    if (!guest && !senderDraftScope && !isClaimingGuestDraft) return;
    hydratedRef.current = true;
    const guestSaved = guest || isClaimingGuestDraft ? loadGuestJobDraft() : null;
    const saved =
      guestSaved ?? (!guest && senderDraftScope ? loadSenderJobDraft(senderDraftScope) : null);
    if (!saved?.values) return;
    const restored = { ...(saved.values as Partial<JobCreateForm>) };
    const st = restored.pickupState || defaultState;
    if (restored.pickupAt && !isDatetimeLocalNotInPast(restored.pickupAt, st)) {
      restored.pickupAt = defaultPickupDatetimeLocal(st);
    }
    restored.siteManeuverability = normalizeManeuverability(restored.siteManeuverability);
    restored.siteFacility = normalizeFacility(restored.siteFacility);
    const merged: JobCreateForm = { ...buildInitialDefaults(defaultState), ...restored };
    form.reset(merged);

    if ((merged.extraPickups?.length ?? 0) > 0 || (merged.extraDropoffs?.length ?? 0) > 0) {
      setHasMultiStops(true);
    }
    if (merged.dropoffWindowStart || merged.dropoffWindowEnd) {
      setHasReceivingHours(true);
    }
    if (merged.requiresSiteInduction || merged.siteInductionUrl?.trim() || merged.dropoffInductionUrl?.trim()) {
      setHasSiteInduction(true);
    }
    const tile = resolveActiveFreightTile(merged.loadTypes, merged.loadTypeSubtypes);
    if (AU_FREIGHT_TILES.some((t) => t.id === tile && t.tier === 'specialised')) {
      setShowSpecialisedTiles(true);
    }
    if (isClaimingGuestDraft && guestSaved?.values) {
      // Guest already completed the steps before registering — take them straight to Review
      // (or the saved step if they clicked Sign In partway through).
      const targetStep: GuestPostStepId =
        saved.step && GUEST_POST_STEPS.some((s) => s.id === saved.step)
          ? (saved.step as GuestPostStepId)
          : 'review';
      const targetIdx = GUEST_POST_STEPS.findIndex((s) => s.id === targetStep);
      setStepId(targetStep);
      if (targetIdx > 0) {
        setFarthestStepIdx((prev) => Math.max(prev, targetIdx));
      }
      if (senderDraftScope) {
        saveSenderJobDraft(senderDraftScope, {
          values: merged as unknown as Record<string, unknown>,
          step: targetStep,
        });
      }
    } else if (saved.step && GUEST_POST_STEPS.some((s) => s.id === saved.step)) {
      const restoredIdx = GUEST_POST_STEPS.findIndex((s) => s.id === saved.step);
      setStepId(saved.step as GuestPostStepId);
      if (restoredIdx > 0) {
        setFarthestStepIdx((prev) => Math.max(prev, restoredIdx));
      }
    }
    setRestoredDraft(true);
  }, [cloneFromId, defaultState, form, guest, isClaimingGuestDraft, isEdit, senderDraftScope]);

  const autoSaveTimerRef = useRef<number | undefined>(undefined);
  const suppressAutoSaveRef = useRef(false);
  // Subscribe to RHF's Proxy `isDirty` so auto-save guards always see accurate dirty state.
  void form.formState.isDirty;
  const cancelPendingAutoSave = () => {
    if (autoSaveTimerRef.current != null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = undefined;
    }
  };

  // Debounced auto-save to localStorage (create / guest modes only — never overwrite draft during edit or clone)
  useEffect(() => {
    if (isEdit || cloneFromId) return;
    if (!guest && !senderDraftScope) return;
    const sub = form.watch((values) => {
      if (suppressAutoSaveRef.current || !form.formState.isDirty) return;
      cancelPendingAutoSave();
      autoSaveTimerRef.current = window.setTimeout(() => {
        autoSaveTimerRef.current = undefined;
        if (suppressAutoSaveRef.current || !form.formState.isDirty) return;
        if (guest) {
          saveGuestJobDraft({
            values: values as Record<string, unknown>,
            step: stepId,
          });
        } else {
          saveSenderJobDraft(senderDraftScope, {
            values: values as Record<string, unknown>,
            step: stepId,
          });
        }
      }, 400);
    });
    return () => {
      cancelPendingAutoSave();
      sub.unsubscribe();
    };
  }, [cloneFromId, form, guest, isEdit, senderDraftScope, stepId]);

  const setPinnedStopCoord = (
    key: string,
    pt: { lat: number; lng: number },
    addressKey: string,
  ) => {
    updateStopCoords((prev) => ({
      ...prev,
      [key]: { lat: pt.lat, lng: pt.lng, addressKey, pinned: true },
    }));
  };

  // Cargo numbers & live vehicle recommendation
  const deadWeightKg = Number.isFinite(Number(pickupWeightKg)) && Number(pickupWeightKg) > 0
    ? Number(pickupWeightKg)
    : 0;
  const cargoForRecommend = useMemo(
    () => ({
      deadWeightKg,
      lengthCm: Number.isFinite(Number(lengthCm)) ? Number(lengthCm) : 0,
      widthCm: Number.isFinite(Number(widthCm)) ? Number(widthCm) : 0,
      heightCm: Number.isFinite(Number(heightCm)) ? Number(heightCm) : 0,
    }),
    [deadWeightKg, lengthCm, widthCm, heightCm],
  );

  const localChargeable = useMemo(() => {
    if (
      cargoForRecommend.deadWeightKg <= 0 ||
      cargoForRecommend.lengthCm <= 0 ||
      cargoForRecommend.widthCm <= 0 ||
      cargoForRecommend.heightCm <= 0
    ) {
      return null;
    }
    return chargeableWeightKg(cargoForRecommend);
  }, [cargoForRecommend]);

  const cargoOverLimit =
    localChargeable != null && isChargeableOverLimit(localChargeable);

  const recommend = useQuery({
    queryKey: [
      'jobs',
      'recommend',
      cargoForRecommend.deadWeightKg,
      cargoForRecommend.lengthCm,
      cargoForRecommend.widthCm,
      cargoForRecommend.heightCm,
      loadTypes.join(','),
    ],
    queryFn: () => recommendVehicle({ ...cargoForRecommend, loadTypes }),
    enabled:
      cargoForRecommend.deadWeightKg > 0 &&
      cargoForRecommend.lengthCm > 0 &&
      cargoForRecommend.widthCm > 0 &&
      cargoForRecommend.heightCm > 0 &&
      cargoForRecommend.deadWeightKg <= MAX_JOB_DEAD_WEIGHT_KG &&
      cargoForRecommend.lengthCm <= MAX_JOB_LENGTH_CM &&
      cargoForRecommend.widthCm <= MAX_JOB_WIDTH_CM &&
      cargoForRecommend.heightCm <= MAX_JOB_HEIGHT_CM &&
      !cargoOverLimit,
    retry: false,
    staleTime: 15_000,
  });

  const vehicleSpecs = useMemo(() => {
    const classes = vehicleMeta.data?.classes;
    if (!classes || classes.length === 0) return [...SELECTABLE_VEHICLE_SPECS];
    const defaultByCode = new Map<string, (typeof CLOX_VEHICLE_SPECS)[number]>(
      CLOX_VEHICLE_SPECS.map((s) => [s.code, s]),
    );
    return [...classes]
      .sort((a, b) => a.rank - b.rank)
      .map((c) => {
        const def = defaultByCode.get(c.code);
        return {
          code: c.code,
          name: c.name || def?.name || c.code.replace(/_/g, ' '),
          subTitle:
            def?.subTitle ||
            t('jobs.wizard.vehicleUpToTonnes', {
              tonnes: (c.maxChargeableWeightKg / 1000).toFixed(1),
              defaultValue: 'Up to {{tonnes}}t',
            }),
          minLicence: c.minLicenceClass || def?.minLicence || 'C',
          rank: c.rank,
          maxChargeableWeightKg: c.maxChargeableWeightKg,
          maxLengthCm: c.maxLengthCm,
          maxWidthCm: c.maxWidthCm,
          maxHeightCm: c.maxHeightCm,
        };
      });
  }, [vehicleMeta.data?.classes, t]);

  const recommendedCode = recommend.data?.recommendedVehicleClass ?? '';
  const recommendedVehicleSpec = useMemo(
    () => (recommendedCode ? vehicleSpecs.find((v) => v.code === recommendedCode) ?? null : null),
    [vehicleSpecs, recommendedCode],
  );
  const effectiveVehicleClass = minVehicleClass || recommendedCode || 'RIGID_1_2T';
  const effectiveVehicleSpec = useMemo(
    () => vehicleSpecs.find((v) => v.code === effectiveVehicleClass) ?? vehicleSpecs[0],
    [vehicleSpecs, effectiveVehicleClass],
  );
  const weightOnlyRecommendedSpec = useMemo(() => {
    if (deadWeightKg <= 0) return null;
    const compatible = vehicleSpecs.filter((v) =>
      isVehicleClassCompatibleWithLoadTypes(v.code, loadTypes),
    );
    const pool = compatible.length > 0 ? compatible : vehicleSpecs;
    return pool.find((v) => deadWeightKg <= v.maxChargeableWeightKg) ?? null;
  }, [vehicleSpecs, loadTypes, deadWeightKg]);
  const isSizedByDimensions = Boolean(
    recommendedVehicleSpec &&
      weightOnlyRecommendedSpec &&
      recommendedVehicleSpec.rank > weightOnlyRecommendedSpec.rank &&
      (localChargeable == null || localChargeable <= deadWeightKg + 0.5),
  );
  const selectedWaitClass = useMemo(() => {
    const code = effectiveVehicleClass.trim().toUpperCase();
    return vehicleMeta.data?.classes?.find((c) => c.code === code) ?? null;
  }, [effectiveVehicleClass, vehicleMeta.data?.classes]);
  const freeWaitPickupMinutes =
    selectedWaitClass?.freeWaitPickupMinutes ?? waitPolicyMeta.data?.freeWaitPickupMinutes ?? 30;
  const freeWaitDropMinutes =
    selectedWaitClass?.freeWaitDropMinutes ?? waitPolicyMeta.data?.freeWaitDropMinutes ?? 60;

  // Sync recommended vehicle class when cargo or load types change:
  // - If the sender hasn't manually overridden the truck class, always follow recommendedCode (both up and down).
  // - If the sender manually picked a larger class, keep it unless cargo outgrows it or load types become incompatible.
  useEffect(() => {
    if (!recommendedCode) return;
    const recSpec = vehicleSpecs.find((v) => v.code === recommendedCode);
    const curSpec = vehicleSpecs.find((v) => v.code === minVehicleClass);
    const curIncompatible =
      Boolean(minVehicleClass) && !isVehicleClassCompatibleWithLoadTypes(minVehicleClass, loadTypes);
    const curTooSmallForDims =
      Boolean(curSpec) &&
      (curSpec!.maxLengthCm < cargoForRecommend.lengthCm ||
        curSpec!.maxWidthCm < cargoForRecommend.widthCm ||
        curSpec!.maxHeightCm < cargoForRecommend.heightCm);
    const curTooSmallForRec = Boolean(recSpec && curSpec && curSpec.rank < recSpec.rank);

    if (!vehicleManuallySelectedRef.current) {
      if (minVehicleClass !== recommendedCode) {
        form.setValue('minVehicleClass', recommendedCode, { shouldDirty: false });
      }
      return;
    }

    if (!minVehicleClass || curIncompatible || curTooSmallForDims || curTooSmallForRec) {
      vehicleManuallySelectedRef.current = false;
      form.setValue('minVehicleClass', recommendedCode, { shouldDirty: false });
    }
  }, [recommendedCode, minVehicleClass, vehicleSpecs, loadTypes, cargoForRecommend, form]);

  // Multi-stop / linehaul pricing rules (AU freight):
  // - Long-haul / interstate routes (> LINEHAUL_LOCK_KM, e.g. >250 km) use Per-km linehaul even with multiple drops.
  // - Local / metro multi-stop runs (<= 250 km) use Hourly (min 4 hours) to cover loading & wait time across stops.
  const isMultiStop = hasMultiStops && (extraPickups.length > 0 || extraDropoffs.length > 0);
  const isLongHaul =
    routeEstimate != null &&
    Number.isFinite(routeEstimate.distanceKm) &&
    routeEstimate.distanceKm > LINEHAUL_LOCK_KM;
  const isLinehaulLockedPerKm = isLongHaul;
  const isMultiStopLockedHourly = isMultiStop && !isLongHaul;

  useEffect(() => {
    if (isMultiStopLockedHourly && pricingModel !== 'HOURLY') {
      form.setValue('pricingModel', 'HOURLY', { shouldDirty: true });
    } else if (isLinehaulLockedPerKm && pricingModel !== 'PER_KM') {
      form.setValue('pricingModel', 'PER_KM', { shouldDirty: true });
    }
  }, [isMultiStopLockedHourly, isLinehaulLockedPerKm, pricingModel, form]);

  // Route preview calculation whenever route suburbs/postcodes are ready
  const extraStopsSig = JSON.stringify({
    p: extraPickups.map((x) => [x.suburb, x.state, x.postcode]),
    d: extraDropoffs.map((x) => [x.suburb, x.state, x.postcode]),
  });

  useEffect(() => {
    const pSub = pickupSuburb?.trim() ?? '';
    const pPc = pickupPostcode?.trim() ?? '';
    const dSub = dropoffSuburb?.trim() ?? '';
    const dPc = dropoffPostcode?.trim() ?? '';
    if (pSub.length < 2 || !isValidAuPostcodeForState(pPc, pickupState)) return;
    if (dSub.length < 2 || !isValidAuPostcodeForState(dPc, dropoffState)) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setRouteLoading(true);
      setRouteError(null);
      try {
        const nextCoords: StopCoordsMap = { ...stopCoordsRef.current };
        const ensureCoord = async (key: string, st: string, pc: string, sub: string) => {
          const addrKey = makeStopAddressKey(st, pc, sub);
          if (nextCoords[key]?.addressKey === addrKey) return;
          const pt = await resolveLocalityCached(st, pc, sub);
          // Only cache real resolved coordinates; never poison stopCoords with a transient fallback
          if (!pt.isFallback) {
            nextCoords[key] = { lat: pt.lat, lng: pt.lng, addressKey: addrKey };
          }
        };

        await ensureCoord('pickup', pickupState, pPc, pSub);
        await ensureCoord('dropoff', dropoffState, dPc, dSub);
        if (hasMultiStops) {
          for (let i = 0; i < extraPickups.length; i++) {
            const ep = extraPickups[i]!;
            if (ep.suburb?.trim() && ep.postcode?.trim()) {
              await ensureCoord(`extra-pickup-${i}`, ep.state || pickupState, ep.postcode, ep.suburb);
            }
          }
          for (let i = 0; i < extraDropoffs.length; i++) {
            const ed = extraDropoffs[i]!;
            if (ed.suburb?.trim() && ed.postcode?.trim()) {
              await ensureCoord(`extra-dropoff-${i}`, ed.state || dropoffState, ed.postcode, ed.suburb);
            }
          }
        }
        if (cancelled) return;
        updateStopCoords((prev) => ({ ...prev, ...nextCoords }));

        const stops = buildStopsFromForm(form.getValues(), nextCoords).map((s) => ({
          ...s,
          addressLine:
            s.addressLine.trim().length >= 3
              ? s.addressLine.trim()
              : `${s.suburb} ${s.state} ${s.postcode}`.trim(),
        }));
        const rawPickupAt = form.getValues('pickupAt');
        const pickupAtIso = (() => {
          try {
            if (!rawPickupAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(rawPickupAt)) {
              return undefined;
            }
            return fromDatetimeLocalValue(rawPickupAt, pickupState || undefined);
          } catch {
            return undefined;
          }
        })();
        const inferredBodyCode = inferJobBodyCode({
          vehicleClassCode: effectiveVehicleClass,
          loadTypeSubtypes,
          siteFacility,
          deadWeightKg,
          requiredTrailerBodyType,
        });
        const route = await previewJobRoute(
          {
            pricingModel: isMultiStopLockedHourly
              ? 'HOURLY'
              : isLinehaulLockedPerKm
                ? 'PER_KM'
                : pricingModel,
            stops,
            vehicleClass: effectiveVehicleClass || undefined,
            requiresDg: hasDg,
            pickupAt: pickupAtIso,
            bodyCode: inferredBodyCode,
            requiresReefer: loadTypes.includes('REEFER'),
            requiresMezzanineFloor:
              isTrailerEquipmentClass(effectiveVehicleClass) && requiresMezzanineFloor,
          },
          { guest },
        );
        if (cancelled) return;
        setRouteEstimate(route);
        setRoutePreviewStops(
          stops.map((s) => ({
            sequence: s.sequence,
            stopType: s.stopType,
            lat: s.lat,
            lng: s.lng,
            label: `${s.suburb} ${s.state}`,
          })),
        );
        if (Number.isFinite(route.distanceKm) && route.distanceKm > 0) {
          form.setValue('distanceKm', route.distanceKm, { shouldDirty: false });
        }
        if (
          !pricingManuallySelectedRef.current &&
          !isMultiStop &&
          route.recommendedPricingModel
        ) {
          form.setValue('pricingModel', route.recommendedPricingModel, { shouldDirty: false });
        }
      } catch (err) {
        if (!cancelled) setRouteError(getErrorDetail(err));
      } finally {
        if (!cancelled) setRouteLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on route inputs
  }, [
    pickupSuburb,
    pickupState,
    pickupPostcode,
    dropoffSuburb,
    dropoffState,
    dropoffPostcode,
    hasMultiStops,
    extraStopsSig,
    pricingModel,
    effectiveVehicleClass,
    hasDg,
    loadTypes,
    loadTypeSubtypes,
    siteFacility,
    deadWeightKg,
    requiredTrailerBodyType,
    requiresMezzanineFloor,
    pickupAt,
  ]);

  // Live rate floor preview (guest public endpoint)
  const floorInput = useMemo(() => {
    if (!effectiveVehicleClass || !routeEstimate) return null;
    const atIso = (() => {
      try {
        if (!pickupAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(pickupAt)) return null;
        return fromDatetimeLocalValue(pickupAt, pickupState || undefined);
      } catch {
        return null;
      }
    })();
    const inferredBodyCode = inferJobBodyCode({
      vehicleClassCode: effectiveVehicleClass,
      loadTypeSubtypes,
      siteFacility,
      deadWeightKg,
      requiredTrailerBodyType,
    });
    return {
      vehicleClassCode: effectiveVehicleClass,
      pricingModel,
      distanceKm: routeEstimate.distanceKm,
      billableHours:
        pricingModel === 'HOURLY'
          ? (routeEstimate.billableHours ?? routeEstimate.minBillableHours ?? 4)
          : undefined,
      at: atIso,
      pickupState,
      bodyCode: inferredBodyCode,
      requiresReefer: loadTypes.includes('REEFER'),
      requiresDg: hasDg,
      requiresMezzanineFloor:
        isTrailerEquipmentClass(effectiveVehicleClass) && requiresMezzanineFloor,
    };
  }, [
    effectiveVehicleClass,
    routeEstimate,
    pricingModel,
    pickupAt,
    pickupState,
    loadTypes,
    loadTypeSubtypes,
    siteFacility,
    deadWeightKg,
    requiredTrailerBodyType,
    hasDg,
    requiresMezzanineFloor,
  ]);

  const floorPreviewQuery = useRateFloorPreview(floorInput, {
    enabled: Boolean(floorInput) && (stepId === 'truck' || stepId === 'review'),
    guest,
  });

  // Helper: sync weight across form fields
  const setCargoWeight = (kg: number) => {
    const clean = Math.round(kg * 10) / 10;
    form.setValue('pickupWeightKg', clean, { shouldDirty: true, shouldValidate: true });
    form.setValue('dropoffWeightKg', clean, { shouldDirty: true });
    form.setValue('deadWeightKg', clean, { shouldDirty: true });
  };

  // Q1: select primary freight tile
  const handleSelectTile = (tileId: EverydayFreightTileId) => {
    setStepError(null);
    const tile = AU_FREIGHT_TILES.find((t) => t.id === tileId);
    if (!tile) return;

    if (tile.id === 'HEAVY_GROUP') {
      const heavyAlready =
        activeNonDgParent === 'VEHICLES_PLANT' ||
        activeNonDgParent === 'HEAVY_MACHINERY' ||
        activeNonDgParent === 'OVERSIZE';
      if (!heavyAlready) {
        const nextParents = hasDg ? ['VEHICLES_PLANT', 'DG'] : ['VEHICLES_PLANT'];
        const nextSubs = ensureDefaultSubtypesForParents(nextParents, [
          'VEHICLES_PLANT:FORKLIFTS',
          ...(hasDg ? loadTypeSubtypes.filter((s) => s.startsWith('DG:')) : []),
        ]);
        form.setValue('loadTypes', nextParents, { shouldDirty: true });
        form.setValue('loadTypeSubtypes', nextSubs, { shouldDirty: true });
      }
      return;
    }

    if (!tile.parentCode) return;
    const nextParents = hasDg ? [tile.parentCode, 'DG'] : [tile.parentCode];
    const dgSubs = hasDg ? loadTypeSubtypes.filter((s) => s.startsWith('DG:')) : [];
    const nextSubs = ensureDefaultSubtypesForParents(
      nextParents,
      [...(tile.defaultSubtype ? [tile.defaultSubtype] : []), ...dgSubs],
    );
    form.setValue('loadTypes', nextParents, { shouldDirty: true });
    form.setValue('loadTypeSubtypes', nextSubs, { shouldDirty: true });

    // Apply smart AU cargo defaults when switching between Pallets / Containers / General
    if (tile.id === 'PALLETS') {
      const p = AU_PALLET_PRESETS[0]!;
      const dims = computePalletFootprint(2, p.lengthCm, p.widthCm, p.heightCm);
      setSelectedPresetId(p.id);
      setUnitQty(2);
      setUnitWeightKg(p.defaultUnitKg);
      form.setValue('lengthCm', dims.lengthCm);
      form.setValue('widthCm', dims.widthCm);
      form.setValue('heightCm', dims.heightCm);
      setCargoWeight(2 * p.defaultUnitKg);
    } else if (tile.id === 'CONTAINERS') {
      const c = AU_CONTAINER_PRESETS[0]!;
      setSelectedPresetId(c.id);
      form.setValue('lengthCm', c.lengthCm);
      form.setValue('widthCm', c.widthCm);
      form.setValue('heightCm', c.heightCm);
      setCargoWeight(c.defaultUnitKg);
    }
  };

  const handleToggleDg = (enabled: boolean) => {
    const base = activeNonDgParent || 'GENERAL';
    const nextParents = enabled ? [base, 'DG'] : [base];
    const nextSubs = ensureDefaultSubtypesForParents(nextParents, loadTypeSubtypes);
    form.setValue('loadTypes', nextParents, { shouldDirty: true });
    form.setValue('loadTypeSubtypes', nextSubs, { shouldDirty: true });
    form.setValue('loadDg', enabled, { shouldDirty: true });
  };

  // Clear stale step-level error as soon as the user edits a field on the active step.
  // Guard on info.type === 'change' so background setValue calls (e.g. distanceKm) never wipe an active error.
  useEffect(() => {
    const subscription = form.watch((_values, info) => {
      if (info.type === 'change') {
        setStepError((prev) => (prev ? null : prev));
      }
    });
    return () => subscription.unsubscribe();
  }, [form]);

  // Validate a specific wizard step (used both on Continue and before final submission)
  const validateStep = (targetStepId: GuestPostStepId): string | null => {
    const v = form.getValues();
    if (targetStepId === 'what') {
      if (!v.loadTypes || v.loadTypes.length === 0) {
        return t('jobs.wizard.valSelectFreight', {
          defaultValue: 'Please select what you are moving.',
        });
      }
      if (!guest && (v.loadDg || v.loadTypes.includes('DG')) && !v.dgDocumentId) {
        return t('jobs.wizard.valUploadDgDoc', {
          defaultValue: 'Please upload your Dangerous Goods (DG) Declaration or Safety Data Sheet (SDS).',
        });
      }
      return null;
    }

    if (targetStepId === 'size') {
      const w = Number(v.pickupWeightKg);
      const l = Number(v.lengthCm);
      const wi = Number(v.widthCm);
      const h = Number(v.heightCm);
      if (!Number.isFinite(w) || w <= 0) {
        return t('jobs.wizard.valValidWeight', {
          defaultValue: 'Enter a valid total cargo weight (kg).',
        });
      }
      if (w > MAX_JOB_DEAD_WEIGHT_KG) {
        return t('jobs.wizard.valMaxWeight', {
          maxKg: MAX_JOB_DEAD_WEIGHT_KG.toLocaleString(),
          defaultValue: 'Total weight cannot exceed {{maxKg}} kg (50 t).',
        });
      }
      if (!Number.isFinite(l) || l <= 0 || l > MAX_JOB_LENGTH_CM) {
        return t('jobs.wizard.valLengthRange', {
          max: MAX_JOB_LENGTH_CM,
          defaultValue: 'Length must be between 1 and {{max}} cm.',
        });
      }
      if (!Number.isFinite(wi) || wi <= 0 || wi > MAX_JOB_WIDTH_CM) {
        return t('jobs.wizard.valWidthRange', {
          max: MAX_JOB_WIDTH_CM,
          defaultValue: 'Width must be between 1 and {{max}} cm.',
        });
      }
      if (!Number.isFinite(h) || h <= 0 || h > MAX_JOB_HEIGHT_CM) {
        return t('jobs.wizard.valHeightRange', {
          max: MAX_JOB_HEIGHT_CM,
          defaultValue: 'Height must be between 1 and {{max}} cm.',
        });
      }
      if (cargoOverLimit) {
        return t('jobs.wizard.valChargeableLimit', {
          maxKg: MAX_JOB_CHARGEABLE_WEIGHT_KG.toLocaleString(),
          defaultValue:
            'Chargeable weight exceeds the {{maxKg}} kg (50 t) limit. Reduce weight or dimensions.',
        });
      }
      return null;
    }

    if (targetStepId === 'route') {
      const pAddr = v.pickupAddressLine?.trim() ?? '';
      if (!pAddr) {
        return t('jobs.wizard.valPickupStreet', {
          defaultValue: 'Enter the pickup street address.',
        });
      }
      if (pAddr.length < 3) {
        return t('jobs.wizard.valPickupStreetMin', {
          defaultValue: 'Enter a full pickup street address (at least 3 characters).',
        });
      }
      if (pAddr.length > 200) {
        return t('jobs.wizard.valPickupStreetMax', {
          defaultValue: 'Pickup street address must be 200 characters or fewer.',
        });
      }
      const pSuburb = v.pickupSuburb?.trim() ?? '';
      if (!pSuburb || pSuburb.length < 2) {
        return t('jobs.wizard.valPickupSuburb', {
          defaultValue: 'Enter the pickup suburb.',
        });
      }
      if (!isValidAuPostcodeForState(v.pickupPostcode, v.pickupState)) {
        return t('jobs.wizard.valPickupPostcode', {
          detail: auPostcodeErrorForState(v.pickupState),
          defaultValue: 'Pickup postcode: {{detail}}',
        });
      }

      const dAddr = v.dropoffAddressLine?.trim() ?? '';
      if (!dAddr) {
        return t('jobs.wizard.valDeliveryStreet', {
          defaultValue: 'Enter the delivery street address.',
        });
      }
      if (dAddr.length < 3) {
        return t('jobs.wizard.valDeliveryStreetMin', {
          defaultValue: 'Enter a full delivery street address (at least 3 characters).',
        });
      }
      if (dAddr.length > 200) {
        return t('jobs.wizard.valDeliveryStreetMax', {
          defaultValue: 'Delivery street address must be 200 characters or fewer.',
        });
      }
      const dSuburb = v.dropoffSuburb?.trim() ?? '';
      if (!dSuburb || dSuburb.length < 2) {
        return t('jobs.wizard.valDeliverySuburb', {
          defaultValue: 'Enter the delivery suburb.',
        });
      }
      if (!isValidAuPostcodeForState(v.dropoffPostcode, v.dropoffState)) {
        return t('jobs.wizard.valDeliveryPostcode', {
          detail: auPostcodeErrorForState(v.dropoffState),
          defaultValue: 'Delivery postcode: {{detail}}',
        });
      }

      if (hasMultiStops) {
        for (let i = 0; i < (v.extraPickups?.length ?? 0); i++) {
          const ep = v.extraPickups[i]!;
          const epAddr = ep.addressLine?.trim() ?? '';
          const epSuburb = ep.suburb?.trim() ?? '';
          if (!epAddr || !epSuburb || epSuburb.length < 2) {
            return t('jobs.wizard.valExtraPickupAddr', {
              num: i + 2,
              defaultValue: 'Enter the street address and suburb for extra pickup #{{num}}.',
            });
          }
          if (epAddr.length < 3) {
            return t('jobs.wizard.valExtraPickupStreetMin', {
              num: i + 2,
              defaultValue:
                'Enter a full street address for extra pickup #{{num}} (at least 3 characters).',
            });
          }
          if (!isValidAuPostcodeForState(ep.postcode, ep.state)) {
            return t('jobs.wizard.valExtraPickupPostcode', {
              num: i + 2,
              detail: auPostcodeErrorForState(ep.state),
              defaultValue: 'Extra pickup #{{num}} postcode: {{detail}}',
            });
          }
        }
        for (let i = 0; i < (v.extraDropoffs?.length ?? 0); i++) {
          const ed = v.extraDropoffs[i]!;
          const edAddr = ed.addressLine?.trim() ?? '';
          const edSuburb = ed.suburb?.trim() ?? '';
          if (!edAddr || !edSuburb || edSuburb.length < 2) {
            return t('jobs.wizard.valExtraDeliveryAddr', {
              num: i + 2,
              defaultValue: 'Enter the street address and suburb for extra delivery #{{num}}.',
            });
          }
          if (edAddr.length < 3) {
            return t('jobs.wizard.valExtraDeliveryStreetMin', {
              num: i + 2,
              defaultValue:
                'Enter a full street address for extra delivery #{{num}} (at least 3 characters).',
            });
          }
          if (!isValidAuPostcodeForState(ed.postcode, ed.state)) {
            return t('jobs.wizard.valExtraDeliveryPostcode', {
              num: i + 2,
              detail: auPostcodeErrorForState(ed.state),
              defaultValue: 'Extra delivery #{{num}} postcode: {{detail}}',
            });
          }
        }
      }
      return null;
    }

    if (targetStepId === 'timing') {
      if (!v.pickupAt?.trim()) {
        return t('jobs.wizard.valChoosePickupTime', {
          defaultValue: 'Choose a pickup date and time.',
        });
      }
      if (!isDatetimeLocalNotInPast(v.pickupAt, v.pickupState)) {
        return t('jobs.wizard.valPickupFuture', {
          defaultValue: 'Pickup time must be in the future.',
        });
      }
      return null;
    }

    if (targetStepId === 'access') {
      return null;
    }

    if (targetStepId === 'receiver') {
      if (!v.receiverName?.trim()) {
        return t('jobs.wizard.valReceiverName', {
          defaultValue: 'Enter the receiver’s name.',
        });
      }
      const phoneCheck = requiredPhoneSchema(
        t('jobs.wizard.valReceiverPhoneRequired', {
          defaultValue: 'Enter the receiver’s phone number.',
        }),
        t('jobs.wizard.valReceiverPhoneFormat', {
          defaultValue: 'Enter a valid Australian phone number (e.g. +61 400 000 000).',
        }),
      ).safeParse(v.receiverPhone?.trim() ?? '');
      if (!phoneCheck.success) {
        return (
          phoneCheck.error.issues[0]?.message ||
          t('jobs.wizard.valReceiverPhoneInvalid', {
            defaultValue: 'Enter a valid Australian phone number.',
          })
        );
      }
      const email = v.receiverEmail?.trim() ?? '';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return t('jobs.wizard.valReceiverEmail', {
          defaultValue: 'Enter a valid receiver email address (for tracking & POD).',
        });
      }
      if (v.receiverAltPhone?.trim()) {
        const altPhoneMsg = t('jobs.wizard.valAltPhone', {
          defaultValue: 'Enter a valid alternate phone number.',
        });
        const altCheck = optionalPhoneSchema(altPhoneMsg).safeParse(
          v.receiverAltPhone.trim(),
        );
        if (!altCheck.success) return altPhoneMsg;
      }
      return null;
    }

    if (targetStepId === 'review') {
      if (!v.siteDisclaimerAccepted) {
        return t('jobs.wizard.valConfirmAccuracy', {
          defaultValue: 'Please confirm your load and site details are accurate before continuing.',
        });
      }
      return null;
    }

    return null;
  };

  const validateCurrentStep = (): string | null => validateStep(stepId);

  /**
   * Validates all wizard steps in order before submitting. If an earlier step
   * has an invalid field (e.g. from a restored draft), navigates directly to
   * that step and shows the error there rather than on the confirmation page.
   */
  const validateAllStepsOrJump = (): boolean => {
    for (const s of GUEST_POST_STEPS) {
      const err = validateStep(s.id);
      if (err) {
        if (s.id !== stepId) {
          setStepId(s.id);
        }
        setStepError(err);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return false;
      }
    }
    setStepError(null);
    return true;
  };

  useEffect(() => {
    setFarthestStepIdx((prev) => Math.max(prev, currentStepIndex));
  }, [currentStepIndex]);

  const handleJumpToStep = (targetId: GuestPostStepId) => {
    const targetIdx = GUEST_POST_STEPS.findIndex((s) => s.id === targetId);
    if (targetIdx < 0 || targetIdx === currentStepIndex) return;
    if (targetIdx <= farthestStepIdx) {
      setStepError(null);
      setStepId(targetId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    // Option A: when jumping forward to an unvisited step, validate intermediate steps in order.
    for (let i = currentStepIndex; i < targetIdx; i++) {
      const stepToCheck = GUEST_POST_STEPS[i]!;
      const err = validateStep(stepToCheck.id);
      if (err) {
        if (stepToCheck.id !== stepId) {
          setStepId(stepToCheck.id);
        }
        setStepError(err);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    setStepError(null);
    setFarthestStepIdx((prev) => Math.max(prev, targetIdx));
    setStepId(targetId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNext = () => {
    const err = validateCurrentStep();
    if (err) {
      setStepError(err);
      return;
    }
    setStepError(null);
    if (currentStepIndex < GUEST_POST_STEPS.length - 1) {
      const nextIdx = currentStepIndex + 1;
      const next = GUEST_POST_STEPS[nextIdx]!.id;
      setFarthestStepIdx((prev) => Math.max(prev, nextIdx));
      setStepId(next);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBack = () => {
    setStepError(null);
    if (currentStepIndex > 0) {
      setStepId(GUEST_POST_STEPS[currentStepIndex - 1]!.id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleResetDraft = () => {
    cancelPendingAutoSave();
    suppressAutoSaveRef.current = true;
    clearGuestJobDraft();
    if (senderDraftScope) {
      clearSenderJobDraft(senderDraftScope);
    }
    form.reset(buildInitialDefaults(defaultState));
    setStepId('what');
    setFarthestStepIdx(0);
    setStepError(null);
    setRestoredDraft(false);
    setHasMultiStops(false);
    setHasReceivingHours(false);
    setHasSiteInduction(false);
    setShowSpecialisedTiles(false);
    setShowCustomPalletDims(false);
    setShowAllTruckClasses(false);
    setRouteEstimate(null);
    updateStopCoords({});
    setSelectedPresetId('au_pallet');
    setUnitQty(2);
    setUnitWeightKg(500);
    setDgDocFilename(null);
    pricingManuallySelectedRef.current = false;
    vehicleManuallySelectedRef.current = false;
    queueMicrotask(() => {
      suppressAutoSaveRef.current = false;
    });
  };

  const handleDgUpload = async (file: File) => {
    if (!senderCompanyId) {
      toast.error(
        t('jobs.wizard.toastCompanyLoading', {
          defaultValue: 'Account company details are still loading. Please try again.',
        }),
      );
      return;
    }
    setDgUploading(true);
    try {
      const doc = await uploadAndConfirmDocument({
        companyId: senderCompanyId,
        docType: 'DG_LICENCE',
        file,
        filenameFallback: 'dg-declaration',
      });
      form.setValue('dgDocumentId', doc.id, { shouldDirty: true });
      setDgDocFilename(file.name);
      setStepError(null);
      toast.success(
        t('jobs.wizard.toastDgAttached', {
          defaultValue: 'DG declaration / SDS attached.',
        }),
      );
    } catch (err) {
      toast.error(getErrorDetail(err));
    } finally {
      setDgUploading(false);
    }
  };

  const handleRepeatPastJob = async (pastJobId: string) => {
    setRepeatingJobId(pastJobId);
    try {
      const src = await getSenderJob(pastJobId);
      applyJobDetailToWizard(src, {
        keepPickupAt: false,
        keepPoReference: false,
      });
      setStepId('review');
      toast.success(
        t('jobs.wizard.toastRepeatLoaded', {
          defaultValue: 'Loaded details from your past job — check pickup time and post.',
        }),
      );
    } catch (err) {
      toast.error(getErrorDetail(err));
    } finally {
      setRepeatingJobId(null);
    }
  };

  const buildFinalValues = (): JobCreateForm => {
    const raw = form.getValues();
    const cleanedWeight =
      Number.isFinite(Number(raw.pickupWeightKg)) && Number(raw.pickupWeightKg) > 0
        ? Number(raw.pickupWeightKg)
        : DEFAULT_STOP_WEIGHT_KG;

    return {
      ...raw,
      deadWeightKg: cleanedWeight,
      pickupWeightKg: cleanedWeight,
      dropoffWeightKg: cleanedWeight,
      minVehicleClass: effectiveVehicleClass || undefined,
      pricingModel: isMultiStopLockedHourly
        ? 'HOURLY'
        : isLinehaulLockedPerKm
          ? 'PER_KM'
          : raw.pricingModel,
      extraPickups: hasMultiStops ? raw.extraPickups : [],
      extraDropoffs: hasMultiStops ? raw.extraDropoffs : [],
      dropoffWindowStart: hasReceivingHours ? raw.dropoffWindowStart : '',
      dropoffWindowEnd: hasReceivingHours ? raw.dropoffWindowEnd : '',
      requiresSiteInduction: hasSiteInduction,
      siteInductionUrl: raw.siteInductionUrl ?? '',
      dropoffInductionUrl: raw.dropoffInductionUrl ?? '',
      siteInductionNotes: raw.siteInductionNotes ?? '',
      loadTypeSubtypes: ensureDefaultSubtypesForParents(raw.loadTypes, raw.loadTypeSubtypes),
      loadDg: raw.loadTypes.includes('DG'),
      siteDisclaimerAccepted: true,
    };
  };

  const senderSubmitMutation = useMutation({
    mutationFn: async (publishNow: boolean) => {
      const finalValues = buildFinalValues();
      // Ensure every stop has freshly resolved locality coordinates before submitting
      // (prevents saving generic state-capital fallback coords if user submits before debounce).
      const resolvedCoords: StopCoordsMap = { ...stopCoordsRef.current };
      const resolveStopIfMissing = async (key: string, st: string, pc: string, sub: string) => {
        if (!sub.trim() || !pc.trim()) return;
        const addrKey = makeStopAddressKey(st, pc, sub);
        if (resolvedCoords[key]?.addressKey === addrKey) return;
        const pt = await resolveLocalityCached(st, pc, sub);
        if (!pt.isFallback) {
          resolvedCoords[key] = { lat: pt.lat, lng: pt.lng, addressKey: addrKey };
        }
      };
      await resolveStopIfMissing(
        'pickup',
        finalValues.pickupState || defaultState,
        finalValues.pickupPostcode || '',
        finalValues.pickupSuburb || '',
      );
      await resolveStopIfMissing(
        'dropoff',
        finalValues.dropoffState || finalValues.pickupState || defaultState,
        finalValues.dropoffPostcode || '',
        finalValues.dropoffSuburb || '',
      );
      for (let i = 0; i < finalValues.extraPickups.length; i++) {
        const ep = finalValues.extraPickups[i]!;
        await resolveStopIfMissing(
          `extra-pickup-${i}`,
          ep.state || finalValues.pickupState || defaultState,
          ep.postcode || '',
          ep.suburb || '',
        );
      }
      for (let i = 0; i < finalValues.extraDropoffs.length; i++) {
        const ed = finalValues.extraDropoffs[i]!;
        await resolveStopIfMissing(
          `extra-dropoff-${i}`,
          ed.state || finalValues.dropoffState || finalValues.pickupState || defaultState,
          ed.postcode || '',
          ed.suburb || '',
        );
      }
      updateStopCoords(resolvedCoords);
      const payload = buildJobPayload(finalValues, resolvedCoords);
      if (isEdit && editJobId) {
        const job = await updateJob(editJobId, payload);
        return { job, publish: null, edited: true };
      }
      const job = await createJob(payload);
      cancelPendingAutoSave();
      if (!cloneFromId) {
        clearGuestJobDraft();
        if (senderDraftScope) clearSenderJobDraft(senderDraftScope);
      }
      if (!publishNow) return { job, publish: null, edited: false };
      try {
        return { job, publish: await requestPublishJob(job.id), edited: false };
      } catch {
        return { job, publish: null, edited: false };
      }
    },
    onSuccess: async ({ job, publish, edited }, publishNow) => {
      if (edited) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['jobs', job.id] }),
          qc.invalidateQueries({ queryKey: ['jobs'] }),
        ]);
        toast.success(
          t('jobs.wizard.toastChangesSaved', { defaultValue: 'Job changes saved.' }),
        );
        navigate(`/jobs/${job.id}`, { replace: true });
        return;
      }
      if (publishNow && publish?.status === 'BLOCKED' && publish.href) {
        toast.info(
          t('jobs.wizard.toastPublishBlocked', {
            defaultValue:
              'Job saved. Complete account verification so CLOX can approve you before carriers see it.',
          }),
        );
        navigate(publish.href, { replace: true });
        return;
      }
      toast.success(
        publishNow
          ? t('jobs.wizard.toastPublished', { defaultValue: 'Job published for carrier bids.' })
          : t('jobs.wizard.toastDraftSaved', { defaultValue: 'Draft job saved.' }),
      );
      navigate(`/jobs/${job.id}`, { replace: true });
    },
    onError: (err) => {
      setStepError(getErrorDetail(err));
    },
  });

  const handleContinueToRegister = () => {
    if (!validateAllStepsOrJump()) return;
    const finalValues = buildFinalValues();

    // Save with step: 'confirm' so authenticated JobDraftForm lands right on Review & Publish
    saveGuestJobDraft({
      values: finalValues as unknown as Record<string, unknown>,
      step: 'confirm',
    });

    const qs = new URLSearchParams();
    const email = loadGuestJobDraft()?.email;
    if (email) qs.set('email', email);
    const invite = searchParams.get('invite')?.trim();
    if (invite) qs.set('invite', invite);
    qs.set('next', `/jobs/new?${GUEST_CLAIM_QUERY}=1`);
    navigate(`/register/sender?${qs.toString()}`);
  };

  const activeParentMeta = useMemo(
    () => CLOX_LOAD_TYPES.find((lt) => lt.code === activeNonDgParent),
    [activeNonDgParent],
  );
  const dgParentMeta = useMemo(
    () => CLOX_LOAD_TYPES.find((lt) => lt.code === 'DG'),
    [],
  );

  const selectedTileMeta = useMemo(
    () => AU_FREIGHT_TILES.find((t) => t.id === activeTileId),
    [activeTileId],
  );

  // Live summary chips shown beneath the progress bar once user advances past Q1
  const summaryPills = useMemo(() => {
    const pills: string[] = [];
    if (activeTileId === 'HEAVY_GROUP') {
      const h = AU_HEAVY_SUB_OPTIONS.find((x) => x.parentCode === activeNonDgParent);
      if (h) {
        pills.push(
          t(`jobs.wizard.heavyOptions.${h.parentCode}.title`, {
            defaultValue: h.title,
          }),
        );
      }
    } else if (selectedTileMeta) {
      pills.push(
        t(`jobs.wizard.tiles.${selectedTileMeta.id}.title`, {
          defaultValue: selectedTileMeta.title,
        }),
      );
    }
    if (hasDg) pills.push(t('jobs.wizard.pillDg', { defaultValue: 'DG' }));
    if (deadWeightKg > 0 && currentStepIndex >= 1) {
      pills.push(
        isPalletMode && typeof unitQty === 'number' && unitQty > 0
          ? unitQty === 1
            ? t('jobs.wizard.pillPalletWeightOne', {
                count: unitQty,
                weight: deadWeightKg.toLocaleString(),
                defaultValue: '{{count}} pallet · {{weight}} kg',
              })
            : t('jobs.wizard.pillPalletWeightMany', {
                count: unitQty,
                weight: deadWeightKg.toLocaleString(),
                defaultValue: '{{count}} pallets · {{weight}} kg',
              })
          : t('jobs.wizard.pillWeightKg', {
              weight: deadWeightKg.toLocaleString(),
              defaultValue: '{{weight}} kg',
            }),
      );
    }
    if (pickupSuburb?.trim() && dropoffSuburb?.trim() && currentStepIndex >= 2) {
      pills.push(
        routeEstimate?.distanceKm
          ? t('jobs.wizard.pillRouteWithKm', {
              from: pickupSuburb.trim(),
              to: dropoffSuburb.trim(),
              km: routeEstimate.distanceKm,
              defaultValue: '{{from}} → {{to}} ({{km}} km)',
            })
          : t('jobs.wizard.pillRoute', {
              from: pickupSuburb.trim(),
              to: dropoffSuburb.trim(),
              defaultValue: '{{from}} → {{to}}',
            }),
      );
    }
    return pills;
  }, [
    activeTileId,
    activeNonDgParent,
    selectedTileMeta,
    hasDg,
    deadWeightKg,
    currentStepIndex,
    isPalletMode,
    unitQty,
    pickupSuburb,
    dropoffSuburb,
    routeEstimate?.distanceKm,
    t,
  ]);

  const progressPct = Math.round(((currentStepIndex + 1) / GUEST_POST_STEPS.length) * 100);

  const getStepSummary = (id: GuestPostStepId): string | null => {
    switch (id) {
      case 'what': {
        const label = selectedTileMeta
          ? t(`jobs.wizard.tiles.${selectedTileMeta.id}.title`, {
              defaultValue: selectedTileMeta.title,
            })
          : activeNonDgParent;
        return hasDg ? `${label} + DG` : label;
      }
      case 'size': {
        if (deadWeightKg <= 0) return null;
        const wStr =
          deadWeightKg >= 1000
            ? `${(deadWeightKg / 1000).toFixed(1).replace(/\.0$/, '')}t`
            : `${deadWeightKg.toLocaleString()} kg`;
        return isPalletMode && Number(unitQty) > 0 ? `${unitQty} pallets · ${wStr}` : wStr;
      }
      case 'route': {
        const from = pickupSuburb?.trim();
        const to = dropoffSuburb?.trim();
        if (!from || !to) return null;
        return routeEstimate?.distanceKm
          ? `${from} → ${to} (${routeEstimate.distanceKm} km)`
          : `${from} → ${to}`;
      }
      case 'timing': {
        if (!pickupAt) return null;
        try {
          const iso = fromDatetimeLocalValue(pickupAt, pickupState);
          const parsed = iso ? new Date(iso) : null;
          if (parsed && !Number.isNaN(parsed.getTime())) {
            const datePart = parsed.toLocaleDateString('en-AU', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });
            const [, tm] = pickupAt.split('T');
            return tm ? `${datePart} · ${tm.slice(0, 5)}` : datePart;
          }
        } catch {
          // Fall back below
        }
        const [d, tm] = pickupAt.split('T');
        return d && tm ? `${d} · ${tm.slice(0, 5)}` : pickupAt;
      }
      case 'access': {
        return siteFacility === 'FORKLIFT_REQUIRED'
          ? 'Forklift'
          : siteFacility === 'RAISED_DOCK'
            ? 'Loading dock'
            : siteFacility === 'GROUND_LEVEL'
              ? 'Ground level'
              : 'Site access';
      }
      case 'truck':
        return effectiveVehicleSpec?.name ?? null;
      case 'receiver':
        return receiverName?.trim() || null;
      case 'review':
        return isEdit
          ? t('jobs.wizard.saveChanges', { defaultValue: 'Save changes' })
          : t('jobs.wizard.postJob', { defaultValue: 'Post job' });
    }
  };

  if (!guest && role !== AppRole.SENDER) {
    return <Navigate to="/" replace />;
  }

  if (cloneFromId && cloneSourceQuery.isLoading) {
    return <LoadingBlock label={t('jobs.loadingDetail')} />;
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_252px] lg:items-start lg:gap-8">
        <div className="mx-auto w-full max-w-2xl min-w-0 lg:mx-0">
          {cloneFromId && cloneSourceQuery.isError ? (
            <Notice tone="error" className="mb-4 text-xs">
              {getErrorDetail(cloneSourceQuery.error)}
            </Notice>
          ) : null}
      {!guest ? (
        <div className="mb-3 flex items-center justify-between gap-2 text-xs">
          <Link
            to={isEdit && editJobId ? `/jobs/${editJobId}` : '/jobs'}
            className="font-semibold text-clox-orange hover:underline"
          >
            {isEdit
              ? t('jobs.wizard.backToJob', { defaultValue: '← Back to job' })
              : t('jobs.wizard.backToJobs', { defaultValue: '← Back to jobs' })}
          </Link>
          {isEdit ? (
            <span className="rounded-full border border-clox-border bg-clox-surface px-2.5 py-0.5 text-[11px] font-medium text-clox-mute">
              {t('jobs.wizard.editingBadge', { defaultValue: 'Editing job' })}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Prominent banner when an unfinished local draft is restored so users know why previous selections appear */}
      {!isEdit && restoredDraft ? (
        <Notice tone="info" className="mb-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-clox-ink">
                {t('jobs.wizard.restoredDraftTitle', {
                  current: currentStepIndex + 1,
                  total: GUEST_POST_STEPS.length,
                  defaultValue: 'Unfinished job draft restored (Question {{current}} of {{total}})',
                })}
              </p>
              <p className="mt-0.5 text-[11px] text-clox-mute">
                {t('jobs.wizard.restoredDraftBody', {
                  defaultValue:
                    'Your previous selections were saved automatically so you don’t lose progress. Continue below or start a new job from scratch.',
                })}
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleResetDraft}
              className="shrink-0"
            >
              {t('jobs.wizard.startNewJobBtn', { defaultValue: 'Start fresh' })}
            </Button>
          </div>
        </Notice>
      ) : null}

      {/* Quick Post: Repeat a past job (authenticated senders on Q1) */}
      {!guest && !isEdit && stepId === 'what' && recentJobs.length > 0 ? (
        <div className="mb-5 rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-clox-ink">
            <History className="h-4 w-4 text-clox-orange" />
            <span>
              {t('jobs.wizard.quickPostTitle', {
                defaultValue: 'Quick Post — Repeat a recent job',
              })}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-clox-mute">
            {t('jobs.wizard.quickPostHint', {
              defaultValue:
                'Pre-fill freight, route, and receiver in one tap and jump straight to review.',
            })}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {recentJobs.map((rj) => (
              <button
                key={rj.id}
                type="button"
                disabled={repeatingJobId !== null}
                onClick={() => void handleRepeatPastJob(rj.id)}
                className="inline-flex items-center gap-1.5 rounded-full border border-clox-border bg-clox-surface-alt px-3 py-1 text-xs font-medium text-clox-ink transition hover:border-clox-orange hover:text-clox-orange disabled:opacity-60"
              >
                {repeatingJobId === rj.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : null}
                <span>
                  {rj.title ||
                    t('jobs.wizard.jobNumberFallback', {
                      id: rj.id.slice(0, 6),
                      defaultValue: 'Job #{{id}}',
                    })}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {/* Progress Header */}
      <div className="mb-5">
        <div className="flex items-center justify-between gap-2 text-xs text-clox-mute">
          <span className="font-semibold text-clox-ink">
            {t('jobs.wizard.stepProgress', {
              current: currentStepIndex + 1,
              total: GUEST_POST_STEPS.length,
              label: t(`jobs.wizard.steps.${currentStepMeta.id}.shortLabel`, {
                defaultValue: currentStepMeta.shortLabel,
              }),
              defaultValue: 'Question {{current}} of {{total}} · {{label}}',
            })}
          </span>
          <div className="flex items-center gap-3">
            {restoredDraft ? (
              <button
                type="button"
                onClick={handleResetDraft}
                className="font-medium text-clox-orange hover:underline"
              >
                {t('jobs.wizard.startFresh', { defaultValue: 'Start fresh' })}
              </button>
            ) : null}
            <span className="font-mono text-[11px]">{progressPct}%</span>
          </div>
        </div>
        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-clox-border/60"
          role="progressbar"
          aria-valuenow={currentStepIndex + 1}
          aria-valuemin={1}
          aria-valuemax={GUEST_POST_STEPS.length}
        >
          <div
            className="h-full rounded-full bg-clox-orange transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Mobile / tablet compact connected-dot strip (desktop uses right-hand sticky rail) */}
        <nav
          aria-label={t('jobs.wizard.stepsNavLabel', { defaultValue: 'Job creation steps' })}
          className="mt-3 flex items-center lg:hidden"
        >
          {GUEST_POST_STEPS.map((s, idx) => {
            const isCurrent = idx === currentStepIndex;
            const isVisited = idx <= farthestStepIdx;
            const isCompleted = isVisited && !isCurrent;
            const stepLabel = t(`jobs.wizard.steps.${s.id}.shortLabel`, {
              defaultValue: s.shortLabel,
            });
            return (
              <div
                key={s.id}
                className={cn('flex items-center', idx < GUEST_POST_STEPS.length - 1 ? 'flex-1' : '')}
              >
                <button
                  type="button"
                  onClick={() => handleJumpToStep(s.id)}
                  title={`${idx + 1}. ${stepLabel}`}
                  aria-label={`${idx + 1}. ${stepLabel}`}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange',
                    isCurrent
                      ? 'clox-step-ripple bg-clox-orange text-white ring-4 ring-clox-orange/15'
                      : isCompleted
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border border-clox-border bg-clox-surface text-clox-mute hover:border-clox-orange/60',
                  )}
                >
                  {isCompleted ? <Check className="h-3 w-3" /> : idx + 1}
                </button>
                {idx < GUEST_POST_STEPS.length - 1 ? (
                  <div
                    className={cn(
                      'mx-1 h-0.5 flex-1 rounded-full transition-colors',
                      idx < farthestStepIdx ? 'bg-emerald-500/70' : 'bg-clox-border',
                    )}
                  />
                ) : null}
              </div>
            );
          })}
        </nav>

        {/* Clickable live summary pills */}
        {summaryPills.length > 0 && currentStepIndex > 0 ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {summaryPills.map((pill) => (
              <span
                key={pill}
                className="rounded-full border border-clox-border bg-clox-surface px-2.5 py-0.5 text-[11px] font-medium text-clox-mute"
              >
                {pill}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* Main Question Card */}
      <div className="clox-card p-5 sm:p-7">
        <div className="mb-5">
          <h1 className="font-display text-xl font-bold text-clox-ink sm:text-2xl">
            {t(`jobs.wizard.steps.${currentStepMeta.id}.question`, {
              defaultValue: currentStepMeta.question,
            })}
          </h1>
          <p className="mt-1 text-sm text-clox-mute">
            {stepId === 'review' && isEdit
              ? t('jobs.wizard.reviewEditHelper', {
                  defaultValue:
                    'Review your updated job details below, then save your changes.',
                })
              : stepId === 'review' && !guest
                ? t('jobs.wizard.reviewSenderHelper', {
                    defaultValue:
                      'Review your job details below, then publish for verified Australian carrier bids or save as a draft.',
                  })
                : t(`jobs.wizard.steps.${currentStepMeta.id}.helper`, {
                    defaultValue: currentStepMeta.helper,
                  })}
          </p>
        </div>

        {stepError ? (
          <Notice tone="error" className="mb-5 text-xs">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{stepError}</span>
            </div>
          </Notice>
        ) : null}

        {/* ==================== Q1: WHAT ARE YOU MOVING? ==================== */}
        {stepId === 'what' ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {AU_FREIGHT_TILES.filter((t) => t.tier === 'everyday').map((tile) => {
                const Icon = tileIcon(tile.id);
                const selected = activeTileId === tile.id;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => handleSelectTile(tile.id)}
                    className={cn(
                      'flex items-start gap-3 rounded-clox-md border p-3.5 text-left transition-all',
                      selected
                        ? 'border-clox-orange bg-clox-orange/5 ring-1 ring-clox-orange shadow-xs'
                        : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                    )}
                  >
                    <div
                      className={cn(
                        'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                        selected
                          ? 'border-clox-orange bg-clox-orange text-white'
                          : 'border-clox-border bg-clox-surface-alt text-clox-mute',
                      )}
                    >
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-clox-ink">
                          {t(`jobs.wizard.tiles.${tile.id}.title`, { defaultValue: tile.title })}
                        </span>
                        {selected ? <Check className="h-4 w-4 shrink-0 text-clox-orange" /> : null}
                      </div>
                      <p className="mt-0.5 text-xs text-clox-mute">
                        {t(`jobs.wizard.tiles.${tile.id}.examples`, { defaultValue: tile.examples })}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Expandable specialised AU categories */}
            <div>
              <button
                type="button"
                onClick={() => setShowSpecialisedTiles((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-clox-orange hover:underline"
              >
                <span>
                  {showSpecialisedTiles
                    ? t('jobs.wizard.hideSpecialisedFreight', {
                        defaultValue: 'Hide specialised freight',
                      })
                    : t('jobs.wizard.showSpecialisedFreight', {
                        defaultValue: 'Shipping containers, liquids, high-value, or waste?',
                      })}
                </span>
                {showSpecialisedTiles ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showSpecialisedTiles ? (
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {AU_FREIGHT_TILES.filter((t) => t.tier === 'specialised').map((tile) => {
                    const Icon = tileIcon(tile.id);
                    const selected = activeTileId === tile.id;
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        onClick={() => handleSelectTile(tile.id)}
                        className={cn(
                          'flex items-start gap-3 rounded-clox-md border p-3.5 text-left transition-all',
                          selected
                            ? 'border-clox-orange bg-clox-orange/5 ring-1 ring-clox-orange shadow-xs'
                            : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                        )}
                      >
                        <div
                          className={cn(
                            'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                            selected
                              ? 'border-clox-orange bg-clox-orange text-white'
                              : 'border-clox-border bg-clox-surface-alt text-clox-mute',
                          )}
                        >
                          <Icon className="h-4.5 w-4.5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-clox-ink">
                              {t(`jobs.wizard.tiles.${tile.id}.title`, {
                                defaultValue: tile.title,
                              })}
                            </span>
                            {selected ? (
                              <Check className="h-4 w-4 shrink-0 text-clox-orange" />
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xs text-clox-mute">
                            {t(`jobs.wizard.tiles.${tile.id}.examples`, {
                              defaultValue: tile.examples,
                            })}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* If Machinery / Vehicles / Oversize chosen, pick which one */}
            {activeTileId === 'HEAVY_GROUP' ? (
              <div className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
                <p className="text-xs font-semibold text-clox-ink">
                  {t('jobs.wizard.heavyFreightPrompt', {
                    defaultValue: 'Which type of heavy or oversize freight?',
                  })}
                </p>
                <div className="mt-2.5 grid grid-cols-1 gap-2">
                  {AU_HEAVY_SUB_OPTIONS.map((opt) => {
                    const isPicked = activeNonDgParent === opt.parentCode;
                    return (
                      <button
                        key={opt.parentCode}
                        type="button"
                        onClick={() => {
                          const nextParents = hasDg ? [opt.parentCode, 'DG'] : [opt.parentCode];
                          const dgSubs = hasDg
                            ? loadTypeSubtypes.filter((s) => s.startsWith('DG:'))
                            : [];
                          form.setValue('loadTypes', nextParents, { shouldDirty: true });
                          form.setValue(
                            'loadTypeSubtypes',
                            ensureDefaultSubtypesForParents(nextParents, [
                              opt.defaultSubtype,
                              ...dgSubs,
                            ]),
                            { shouldDirty: true },
                          );
                        }}
                        className={cn(
                          'rounded-clox-sm border p-3 text-left transition',
                          isPicked
                            ? 'border-clox-orange bg-clox-surface ring-1 ring-clox-orange'
                            : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-clox-ink">
                            {t(`jobs.wizard.heavyOptions.${opt.parentCode}.title`, {
                              defaultValue: opt.title,
                            })}
                          </span>
                          {isPicked ? <Check className="h-3.5 w-3.5 text-clox-orange" /> : null}
                        </div>
                        <p className="mt-0.5 text-[11px] text-clox-mute">
                          {t(`jobs.wizard.heavyOptions.${opt.parentCode}.examples`, {
                            defaultValue: opt.examples,
                          })}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Contextual sub-type chips (optional refinement; default already selected) */}
            {activeParentMeta && activeParentMeta.subtypes.length > 0 ? (
              <div className="rounded-clox-md border border-clox-border bg-clox-surface-alt/70 p-3.5">
                <p className="text-xs font-semibold text-clox-ink">
                  {t('jobs.wizard.subtypesPrompt', {
                    defaultValue: 'More specifically (optional refinement)',
                  })}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeParentMeta.subtypes.map((st) => {
                    const selected = loadTypeSubtypes.includes(st.code);
                    return (
                      <label
                        key={st.code}
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition',
                          selected
                            ? 'border-clox-orange bg-clox-surface text-clox-ink shadow-2xs'
                            : 'border-clox-border bg-clox-surface text-clox-mute hover:border-clox-orange/50',
                        )}
                      >
                        <ChoiceCheckbox
                          checked={selected}
                          onChange={() => {
                            const next = nextLoadTypeSubtypesOnToggle(
                              loadTypeSubtypes,
                              st.code,
                              !selected,
                            );
                            if (
                              selected &&
                              !next.some((s) => subtypeParentCode(s) === activeParentMeta.code)
                            ) {
                              return;
                            }
                            form.setValue('loadTypeSubtypes', next, { shouldDirty: true });
                          }}
                          className="mt-0"
                        />
                        <span>
                          {t(`jobs.wizard.subtypes.${st.code.replace(/:/g, '_')}`, {
                            defaultValue: st.defaultName,
                          })}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Contextual AU note */}
            {selectedTileMeta?.auNote ? (
              <Notice tone="info" className="text-xs">
                {t(`jobs.wizard.tiles.${selectedTileMeta.id}.auNote`, {
                  defaultValue: selectedTileMeta.auNote,
                })}
              </Notice>
            ) : activeTileId === 'HEAVY_GROUP' ? (() => {
              const heavyOpt = AU_HEAVY_SUB_OPTIONS.find(
                (x) => x.parentCode === activeNonDgParent,
              );
              return heavyOpt ? (
                <Notice tone="info" className="text-xs">
                  {t(`jobs.wizard.heavyOptions.${heavyOpt.parentCode}.auNote`, {
                    defaultValue: heavyOpt.auNote,
                  })}
                </Notice>
              ) : null;
            })() : null}

            {/* Dangerous Goods Yes/No branch */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Flame className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="text-sm font-semibold text-clox-ink">
                      {t('jobs.wizard.dgQuestion', {
                        defaultValue: 'Does this load contain Dangerous Goods?',
                      })}
                    </p>
                    <p className="text-xs text-clox-mute">
                      {t('jobs.wizard.dgHelper', {
                        defaultValue:
                          'Chemicals, flammables, gas cylinders, aerosols, or lithium batteries (ADG Code).',
                      })}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleToggleDg(false)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition',
                      !hasDg
                        ? 'border-clox-orange bg-clox-orange text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute',
                    )}
                  >
                    {t('jobs.wizard.no', { defaultValue: 'No' })}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleDg(true)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition',
                      hasDg
                        ? 'border-amber-600 bg-amber-600 text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute',
                    )}
                  >
                    {t('jobs.wizard.yes', { defaultValue: 'Yes' })}
                  </button>
                </div>
              </div>

              {hasDg && dgParentMeta ? (
                <div className="mt-3 border-t border-clox-border pt-3 space-y-2.5">
                  <p className="text-xs font-medium text-clox-ink">
                    {t('jobs.wizard.dgSelectClasses', {
                      defaultValue: 'Select Dangerous Goods class(es):',
                    })}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {dgParentMeta.subtypes.map((st) => {
                      const selected = loadTypeSubtypes.includes(st.code);
                      return (
                        <label
                          key={st.code}
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition',
                            selected
                              ? 'border-amber-600 bg-amber-600 text-white shadow-2xs'
                              : 'border-clox-border bg-clox-surface text-clox-mute hover:border-amber-500/60',
                          )}
                        >
                          <ChoiceCheckbox
                            checked={selected}
                            onChange={() => {
                              const next = nextLoadTypeSubtypesOnToggle(
                                loadTypeSubtypes,
                                st.code,
                                !selected,
                              );
                              if (selected && !next.some((s) => subtypeParentCode(s) === 'DG')) {
                                return;
                              }
                              form.setValue('loadTypeSubtypes', next, { shouldDirty: true });
                            }}
                            className="mt-0"
                          />
                          <span>
                            {t(`jobs.wizard.subtypes.${st.code.replace(/:/g, '_')}`, {
                              defaultValue: st.defaultName,
                            })}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {guest ? (
                    <p className="text-[11px] text-clox-mute">
                      {t('jobs.wizard.dgGuestNote', {
                        defaultValue:
                          'Only DG-licensed Australian carriers can bid. You’ll upload your SDS / DG Declaration right after creating your account, before publishing.',
                      })}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <FileInput
                        className="mb-0"
                        label={t('jobs.wizard.dgFileLabel', {
                          defaultValue: 'Dangerous Goods (DG) Declaration / SDS Document',
                        })}
                        hint={t('jobs.wizard.dgFileHint', {
                          defaultValue: 'Upload PDF or photo. Only DG-licensed carriers can bid.',
                        })}
                        accept=".pdf,image/png,image/jpeg,image/webp"
                        fileName={dgDocFilename}
                        disabled={dgUploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleDgUpload(file);
                        }}
                      />
                      {dgDocumentId ? (
                        <div className="flex items-center justify-between gap-2 rounded-clox-sm border border-clox-border bg-clox-surface px-2.5 py-1.5 text-xs">
                          <span className="inline-flex items-center gap-1.5 truncate font-medium text-[var(--status-ok)]">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-clox-orange" />
                            ✓{' '}
                            {dgDocFilename ||
                              t('jobs.wizard.dgDocAttached', {
                                defaultValue: 'DG document attached',
                              })}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void openDocumentContent(dgDocumentId).catch((err) =>
                                toast.error(getErrorDetail(err)),
                              )
                            }
                          >
                            {t('jobs.wizard.viewDoc', { defaultValue: 'View' })}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* ==================== Q2: HOW BIG AND HEAVY? ==================== */}
        {stepId === 'size' ? (
          <div className="space-y-5">
            {isPalletMode ? (
              <>
                <div>
                  <p className="text-xs font-semibold text-clox-ink mb-2">
                    {t('jobs.wizard.palletSizeHeading', { defaultValue: 'Pallet size' })}
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {AU_PALLET_PRESETS.map((preset) => {
                      const active = selectedPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setSelectedPresetId(preset.id);
                            const q = typeof unitQty === 'number' && unitQty >= 1 ? unitQty : 1;
                            const dims = computePalletFootprint(
                              q,
                              preset.lengthCm,
                              preset.widthCm,
                              preset.heightCm,
                            );
                            form.setValue('lengthCm', dims.lengthCm, { shouldDirty: true });
                            form.setValue('widthCm', dims.widthCm, { shouldDirty: true });
                            form.setValue('heightCm', dims.heightCm, { shouldDirty: true });
                            const u =
                              typeof unitWeightKg === 'number' && unitWeightKg > 0
                                ? unitWeightKg
                                : preset.defaultUnitKg;
                            setUnitWeightKg(u);
                            setCargoWeight(q * u);
                          }}
                          className={cn(
                            'rounded-clox-md border p-3 text-left transition',
                            active
                              ? 'border-clox-orange bg-clox-orange/5 ring-1 ring-clox-orange'
                              : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                          )}
                        >
                          <p className="text-xs font-semibold text-clox-ink">
                            {t(`jobs.wizard.presets.${preset.id}.label`, {
                              defaultValue: preset.label,
                            })}
                          </p>
                          <p className="mt-0.5 text-[11px] text-clox-mute">
                            {t(`jobs.wizard.presets.${preset.id}.subLabel`, {
                              defaultValue: preset.subLabel,
                            })}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field
                    type="number"
                    min={1}
                    max={99}
                    step={1}
                    label={t('jobs.wizard.numPalletsLabel', { defaultValue: 'Number of pallets' })}
                    value={unitQty}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (!raw) {
                        setUnitQty('');
                        return;
                      }
                      const q = Math.max(1, Math.min(99, Math.floor(Number(raw))));
                      setUnitQty(q);
                      const preset =
                        AU_PALLET_PRESETS.find((p) => p.id === selectedPresetId) ??
                        AU_PALLET_PRESETS[0]!;
                      const dims = computePalletFootprint(
                        q,
                        preset.lengthCm,
                        preset.widthCm,
                        Number.isFinite(Number(heightCm)) && Number(heightCm) > 0
                          ? Number(heightCm)
                          : preset.heightCm,
                      );
                      form.setValue('lengthCm', dims.lengthCm, { shouldDirty: true });
                      form.setValue('widthCm', dims.widthCm, { shouldDirty: true });
                      form.setValue('heightCm', dims.heightCm, { shouldDirty: true });
                      if (typeof unitWeightKg === 'number' && unitWeightKg > 0) {
                        setCargoWeight(q * unitWeightKg);
                      }
                    }}
                  />
                  <Field
                    type="number"
                    min={1}
                    step="10"
                    label={t('jobs.wizard.weightPerPalletLabel', {
                      defaultValue: 'Weight per pallet (kg)',
                    })}
                    value={unitWeightKg}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (!raw) {
                        setUnitWeightKg('');
                        return;
                      }
                      const u = Number(raw);
                      if (Number.isFinite(u) && u > 0) {
                        setUnitWeightKg(u);
                        const q = typeof unitQty === 'number' && unitQty >= 1 ? unitQty : 1;
                        setCargoWeight(q * u);
                      }
                    }}
                  />
                  <Field
                    type="number"
                    min={1}
                    step="1"
                    label={t('jobs.wizard.totalWeightLabel', { defaultValue: 'Total weight (kg)' })}
                    required
                    {...form.register('pickupWeightKg', {
                      valueAsNumber: true,
                      onChange: (e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n > 0) {
                          form.setValue('deadWeightKg', n);
                          form.setValue('dropoffWeightKg', n);
                        }
                      },
                    })}
                  />
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowCustomPalletDims((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-clox-orange hover:underline"
                  >
                    <span>
                      {showCustomPalletDims
                        ? t('jobs.wizard.hideCustomDims', {
                            defaultValue: 'Hide custom dimensions',
                          })
                        : t('jobs.wizard.adjustCustomDims', {
                            length: lengthCm,
                            width: widthCm,
                            height: heightCm,
                            defaultValue:
                              'Adjust pallet height or custom dimensions ({{length}} × {{width}} × {{height}} cm)',
                          })}
                    </span>
                    {showCustomPalletDims ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {showCustomPalletDims ? (
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <Field
                        type="number"
                        label={t('jobs.wizard.lengthCmLabel', { defaultValue: 'Length (cm)' })}
                        required
                        {...form.register('lengthCm', { valueAsNumber: true })}
                      />
                      <Field
                        type="number"
                        label={t('jobs.wizard.widthCmLabel', { defaultValue: 'Width (cm)' })}
                        required
                        {...form.register('widthCm', { valueAsNumber: true })}
                      />
                      <Field
                        type="number"
                        label={t('jobs.wizard.heightCmLabel', { defaultValue: 'Height (cm)' })}
                        required
                        {...form.register('heightCm', { valueAsNumber: true })}
                      />
                    </div>
                  ) : null}
                </div>
              </>
            ) : isContainerMode ? (
              <>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {AU_CONTAINER_PRESETS.map((preset) => {
                    const active = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setSelectedPresetId(preset.id);
                          form.setValue('lengthCm', preset.lengthCm, { shouldDirty: true });
                          form.setValue('widthCm', preset.widthCm, { shouldDirty: true });
                          form.setValue('heightCm', preset.heightCm, { shouldDirty: true });
                          setCargoWeight(preset.defaultUnitKg);
                        }}
                        className={cn(
                          'rounded-clox-md border p-3.5 text-left transition',
                          active
                            ? 'border-clox-orange bg-clox-orange/5 ring-1 ring-clox-orange'
                            : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                        )}
                      >
                        <p className="text-sm font-semibold text-clox-ink">
                          {t(`jobs.wizard.presets.${preset.id}.label`, {
                            defaultValue: preset.label,
                          })}
                        </p>
                        <p className="mt-0.5 text-xs text-clox-mute">
                          {t(`jobs.wizard.presets.${preset.id}.subLabel`, {
                            defaultValue: preset.subLabel,
                          })}
                        </p>
                      </button>
                    );
                  })}
                </div>
                <Field
                  type="number"
                  min={1}
                  step="100"
                  label={t('jobs.wizard.grossContainerWeightLabel', {
                    defaultValue: 'Gross container weight (kg)',
                  })}
                  hint={t('jobs.wizard.grossContainerWeightHint', {
                    defaultValue:
                      'Include container tare weight (typically ~2,200 kg for 20ft, ~3,800 kg for 40ft).',
                  })}
                  required
                  {...form.register('pickupWeightKg', {
                    valueAsNumber: true,
                    onChange: (e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n > 0) {
                        form.setValue('deadWeightKg', n);
                        form.setValue('dropoffWeightKg', n);
                        const qty = typeof unitQty === 'number' && unitQty >= 1 ? unitQty : 1;
                        setUnitWeightKg(Math.round((n / qty) * 10) / 10);
                      }
                    },
                  })}
                />
              </>
            ) : (
              <>
                {(() => {
                  const quickSizes = getQuickSizesForTile(activeTileId);
                  if (!quickSizes) return null;
                  return (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-clox-mute mb-2">
                        {activeTileId === 'LIQUID'
                          ? t('jobs.wizard.quickSizesLiquidHeading', {
                              defaultValue: 'Common packaging (tap to fill)',
                            })
                          : t('jobs.wizard.quickSizesGeneralHeading', {
                              defaultValue: 'Common sizes (tap to fill)',
                            })}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {quickSizes.items.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              form.setValue('lengthCm', preset.lengthCm, { shouldDirty: true });
                              form.setValue('widthCm', preset.widthCm, { shouldDirty: true });
                              form.setValue('heightCm', preset.heightCm, { shouldDirty: true });
                              setCargoWeight(preset.defaultUnitKg);
                            }}
                            className="rounded-full border border-clox-border bg-clox-surface px-3 py-1 text-xs font-medium text-clox-ink transition hover:border-clox-orange hover:text-clox-orange"
                          >
                            {t(`jobs.wizard.presets.${preset.id}.label`, {
                              defaultValue: preset.label,
                            })}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <Field
                  type="number"
                  min={1}
                  step="1"
                  label={t('jobs.wizard.totalActualWeightLabel', {
                    defaultValue: 'Total actual weight (kg)',
                  })}
                  hint={t('jobs.wizard.totalActualWeightHint', {
                    defaultValue: 'Total weight of the freight to be picked up.',
                  })}
                  required
                  {...form.register('pickupWeightKg', {
                    valueAsNumber: true,
                    onChange: (e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n > 0) {
                        form.setValue('deadWeightKg', n);
                        form.setValue('dropoffWeightKg', n);
                        const qty = typeof unitQty === 'number' && unitQty >= 1 ? unitQty : 1;
                        setUnitWeightKg(Math.round((n / qty) * 10) / 10);
                      }
                    },
                  })}
                />

                <div className="grid grid-cols-3 gap-2">
                  <Field
                    type="number"
                    min={1}
                    label={t('jobs.wizard.lengthCmLabel', { defaultValue: 'Length (cm)' })}
                    required
                    {...form.register('lengthCm', { valueAsNumber: true })}
                  />
                  <Field
                    type="number"
                    min={1}
                    label={t('jobs.wizard.widthCmLabel', { defaultValue: 'Width (cm)' })}
                    required
                    {...form.register('widthCm', { valueAsNumber: true })}
                  />
                  <Field
                    type="number"
                    min={1}
                    label={t('jobs.wizard.heightCmLabel', { defaultValue: 'Height (cm)' })}
                    required
                    {...form.register('heightCm', { valueAsNumber: true })}
                  />
                </div>
              </>
            )}

            {/* Live Vehicle Fit Preview */}
            {deadWeightKg > 0 && localChargeable != null ? (
              <Notice tone={cargoOverLimit ? 'error' : 'info'} className="text-xs">
                {cargoOverLimit ? (
                  <span>
                    {t('jobs.wizard.chargeableOverLimitNotice', {
                      kg: Math.round(localChargeable).toLocaleString(),
                      defaultValue:
                        'Chargeable weight ({{kg}} kg) exceeds the 50,000 kg (50 t) limit. Please reduce weight or dimensions.',
                    })}
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-clox-ink">
                        {t('jobs.wizard.actualWeightSummary', {
                          kg: deadWeightKg.toLocaleString(),
                          defaultValue: 'Actual weight: {{kg}} kg',
                        })}
                        {localChargeable > deadWeightKg + 0.5
                          ? ` · ${t('jobs.wizard.chargeableSummary', {
                              kg: Math.round(localChargeable).toLocaleString(),
                              defaultValue: 'Chargeable: {{kg}} kg',
                            })}`
                          : ''}
                      </p>
                      {localChargeable > deadWeightKg + 0.5 ? (
                        <p className="mt-0.5 text-[11px] text-clox-mute">
                          {t('jobs.wizard.cubicWeightExplain', {
                            defaultValue:
                              'Bulky dimensions increase cubic weight (L × W × H ÷ 4,000), which sizes the truck.',
                          })}
                        </p>
                      ) : isSizedByDimensions ? (
                        <p className="mt-0.5 text-[11px] text-clox-mute">
                          {t('jobs.wizard.dimsDriveTruckHint', {
                            length: cargoForRecommend.lengthCm,
                            width: cargoForRecommend.widthCm,
                            height: cargoForRecommend.heightCm,
                            defaultValue:
                              'Sized by cargo dimensions ({{length}} × {{width}} × {{height}} cm) rather than weight alone.',
                          })}
                        </p>
                      ) : null}
                    </div>
                    {recommend.isFetching ? (
                      <span className="inline-flex items-center gap-1 text-clox-mute">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />{' '}
                        {t('jobs.wizard.matchingTruck', { defaultValue: 'Matching truck…' })}
                      </span>
                    ) : (recommendedVehicleSpec ?? effectiveVehicleSpec) ? (
                      <span className="rounded-full border border-clox-orange/40 bg-clox-surface px-2.5 py-0.5 font-semibold text-clox-orange">
                        {t('jobs.wizard.suggestedTruck', {
                          name: (recommendedVehicleSpec ?? effectiveVehicleSpec)!.name,
                          defaultValue: 'Suggested: {{name}}',
                        })}
                      </span>
                    ) : null}
                  </div>
                )}
              </Notice>
            ) : null}
          </div>
        ) : null}

        {/* ==================== Q3: PICKUP & DELIVERY ROUTE ==================== */}
        {stepId === 'route' ? (
          <div className="space-y-5">
            {/* Pickup */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4 space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <MapPin className="h-4 w-4 text-emerald-600" />
                <h2 className="font-display text-sm font-semibold text-clox-ink">
                  {t('jobs.wizard.pickupAddressHeading', { defaultValue: 'Pickup address' })}
                </h2>
              </div>
              {!guest ? (
                <SenderSavedAddressPicker
                  role="PICKUP"
                  addresses={savedAddresses}
                  allowedStates={enabledStateCodes}
                  currentAddress={{
                    addressLine: pickupAddressLine || '',
                    suburb: pickupSuburb || '',
                    state: pickupState,
                    postcode: pickupPostcode || '',
                    lat: stopCoords.pickup?.lat ?? null,
                    lng: stopCoords.pickup?.lng ?? null,
                  }}
                  onSelect={(addr) => {
                    form.setValue('pickupAddressLine', addr.addressLine, { shouldDirty: true });
                    form.setValue('pickupSuburb', addr.suburb, { shouldDirty: true });
                    form.setValue('pickupState', addr.state, { shouldDirty: true });
                    form.setValue('pickupPostcode', addr.postcode, { shouldDirty: true });
                    if (typeof addr.lat === 'number' && typeof addr.lng === 'number') {
                      setPinnedStopCoord(
                        'pickup',
                        { lat: addr.lat, lng: addr.lng },
                        makeStopAddressKey(addr.state, addr.postcode, addr.suburb),
                      );
                    }
                  }}
                />
              ) : null}
              <AuLocalityPicker
                state={pickupState}
                allowedStates={enabledStateCodes}
                selectedLabel={formatAuLocalityLabel(pickupSuburb, pickupState, pickupPostcode)}
                placeholder={t('jobs.wizard.searchPickupPlaceholder', {
                  suburb: getStateStopDefaults(pickupState).pickupSuburb,
                  postcode: getStateStopDefaults(pickupState).pickupPostcode,
                  defaultValue:
                    'Search pickup suburb or postcode (e.g. {{suburb}} or {{postcode}})…',
                })}
                onSelect={(loc) => {
                  form.setValue('pickupSuburb', loc.suburb, { shouldDirty: true });
                  form.setValue('pickupState', loc.state, { shouldDirty: true });
                  form.setValue('pickupPostcode', loc.postcode, { shouldDirty: true });
                  setPinnedStopCoord(
                    'pickup',
                    { lat: loc.lat, lng: loc.lng },
                    makeStopAddressKey(loc.state, loc.postcode, loc.suburb),
                  );
                }}
              />
              <Field
                label={t('jobs.wizard.streetAddressLabel', { defaultValue: 'Street address' })}
                required
                placeholder={`e.g. ${getStateStopDefaults(pickupState).pickupAddressLine}`}
                {...form.register('pickupAddressLine')}
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Field
                  label={t('jobs.wizard.suburbLabel', { defaultValue: 'Suburb' })}
                  required
                  placeholder={getStateStopDefaults(pickupState).pickupSuburb}
                  {...form.register('pickupSuburb')}
                />
                <Select
                  label={t('jobs.wizard.stateLabel', { defaultValue: 'State' })}
                  required
                  value={pickupState}
                  {...form.register('pickupState')}
                >
                  {AU_STATE_OPTIONS.map((st) => {
                    const disabled =
                      enabledStateCodes != null &&
                      !enabledStateCodes.has(st.code) &&
                      pickupState !== st.code;
                    return (
                      <option key={st.code} value={st.code} disabled={disabled}>
                        {st.label}
                        {disabled
                          ? t('jobs.wizard.comingSoonSuffix', { defaultValue: ' (Coming soon)' })
                          : ''}
                      </option>
                    );
                  })}
                </Select>
                <Field
                  label={t('jobs.wizard.postcodeLabel', { defaultValue: 'Postcode' })}
                  required
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={getStateStopDefaults(pickupState).pickupPostcode}
                  {...form.register('pickupPostcode')}
                />
              </div>
            </div>

            {/* Delivery */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4 space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <MapPin className="h-4 w-4 text-clox-orange" />
                <h2 className="font-display text-sm font-semibold text-clox-ink">
                  {t('jobs.wizard.deliveryAddressHeading', { defaultValue: 'Delivery address' })}
                </h2>
              </div>
              {!guest ? (
                <SenderSavedAddressPicker
                  role="DROPOFF"
                  addresses={savedAddresses}
                  allowedStates={enabledStateCodes}
                  currentAddress={{
                    addressLine: dropoffAddressLine || '',
                    suburb: dropoffSuburb || '',
                    state: dropoffState,
                    postcode: dropoffPostcode || '',
                    lat: stopCoords.dropoff?.lat ?? null,
                    lng: stopCoords.dropoff?.lng ?? null,
                  }}
                  onSelect={(addr) => {
                    form.setValue('dropoffAddressLine', addr.addressLine, { shouldDirty: true });
                    form.setValue('dropoffSuburb', addr.suburb, { shouldDirty: true });
                    form.setValue('dropoffState', addr.state, { shouldDirty: true });
                    form.setValue('dropoffPostcode', addr.postcode, { shouldDirty: true });
                    if (typeof addr.lat === 'number' && typeof addr.lng === 'number') {
                      setPinnedStopCoord(
                        'dropoff',
                        { lat: addr.lat, lng: addr.lng },
                        makeStopAddressKey(addr.state, addr.postcode, addr.suburb),
                      );
                    }
                  }}
                />
              ) : null}
              <AuLocalityPicker
                state={dropoffState}
                allowedStates={enabledStateCodes}
                selectedLabel={formatAuLocalityLabel(dropoffSuburb, dropoffState, dropoffPostcode)}
                placeholder={t('jobs.wizard.searchDeliveryPlaceholder', {
                  suburb: getStateStopDefaults(dropoffState).dropoffSuburb,
                  postcode: getStateStopDefaults(dropoffState).dropoffPostcode,
                  defaultValue:
                    'Search delivery suburb or postcode (e.g. {{suburb}} or {{postcode}})…',
                })}
                onSelect={(loc) => {
                  form.setValue('dropoffSuburb', loc.suburb, { shouldDirty: true });
                  form.setValue('dropoffState', loc.state, { shouldDirty: true });
                  form.setValue('dropoffPostcode', loc.postcode, { shouldDirty: true });
                  setPinnedStopCoord(
                    'dropoff',
                    { lat: loc.lat, lng: loc.lng },
                    makeStopAddressKey(loc.state, loc.postcode, loc.suburb),
                  );
                }}
              />
              <Field
                label={t('jobs.wizard.streetAddressLabel', { defaultValue: 'Street address' })}
                required
                placeholder={`e.g. ${getStateStopDefaults(dropoffState).dropoffAddressLine}`}
                {...form.register('dropoffAddressLine')}
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Field
                  label={t('jobs.wizard.suburbLabel', { defaultValue: 'Suburb' })}
                  required
                  placeholder={getStateStopDefaults(dropoffState).dropoffSuburb}
                  {...form.register('dropoffSuburb')}
                />
                <Select
                  label={t('jobs.wizard.stateLabel', { defaultValue: 'State' })}
                  required
                  value={dropoffState}
                  {...form.register('dropoffState')}
                >
                  {AU_STATE_OPTIONS.map((st) => {
                    const disabled =
                      enabledStateCodes != null &&
                      !enabledStateCodes.has(st.code) &&
                      dropoffState !== st.code;
                    return (
                      <option key={st.code} value={st.code} disabled={disabled}>
                        {st.label}
                        {disabled
                          ? t('jobs.wizard.comingSoonSuffix', { defaultValue: ' (Coming soon)' })
                          : ''}
                      </option>
                    );
                  })}
                </Select>
                <Field
                  label={t('jobs.wizard.postcodeLabel', { defaultValue: 'Postcode' })}
                  required
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={getStateStopDefaults(dropoffState).dropoffPostcode}
                  {...form.register('dropoffPostcode')}
                />
              </div>
            </div>

            {/* Multi-stop branch */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-clox-ink">
                    {t('jobs.wizard.multiStopQuestion', {
                      defaultValue: 'Any extra pickup or delivery stops?',
                    })}
                  </p>
                  <p className="text-xs text-clox-mute">
                    {t('jobs.wizard.multiStopHelper', {
                      defaultValue:
                        'Multi-stop jobs use Hourly pricing (minimum 4 hours) to cover stop and wait time.',
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHasMultiStops(false)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition',
                      !hasMultiStops
                        ? 'border-clox-orange bg-clox-orange text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute',
                    )}
                  >
                    {t('jobs.wizard.singleStopBtn', {
                      defaultValue: 'No, 1 pickup → 1 delivery',
                    })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setHasMultiStops(true)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition',
                      hasMultiStops
                        ? 'border-clox-orange bg-clox-orange text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute',
                    )}
                  >
                    {t('jobs.wizard.multiStopBtn', { defaultValue: 'Yes, multiple stops' })}
                  </button>
                </div>
              </div>

              {hasMultiStops ? (
                <div className="mt-4 space-y-3 border-t border-clox-border pt-3">
                  {extraPickupsArray.fields.map((field, idx) => {
                    const ep = extraPickups[idx];
                    const epState = ep?.state || pickupState;
                    const epRawCoord = stopCoords[`extra-pickup-${idx}`];
                    const epCoord =
                      epRawCoord &&
                      epRawCoord.addressKey ===
                        makeStopAddressKey(epState, ep?.postcode || '', ep?.suburb || '')
                        ? epRawCoord
                        : undefined;
                    return (
                      <div
                        key={field.id}
                        className="rounded-clox-sm border border-clox-border bg-clox-surface-alt p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-clox-ink">
                            {t('jobs.wizard.extraPickupTitle', {
                              num: idx + 2,
                              defaultValue: 'Extra Pickup #{{num}}',
                            })}
                          </span>
                          <button
                            type="button"
                            onClick={() => extraPickupsArray.remove(idx)}
                            className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" />{' '}
                            {t('jobs.wizard.removeStop', { defaultValue: 'Remove' })}
                          </button>
                        </div>
                        {!guest ? (
                          <SenderSavedAddressPicker
                            role="PICKUP"
                            addresses={savedAddresses}
                            allowedStates={enabledStateCodes}
                            currentAddress={{
                              addressLine: ep?.addressLine || '',
                              suburb: ep?.suburb || '',
                              state: epState,
                              postcode: ep?.postcode || '',
                              lat: epCoord?.lat ?? null,
                              lng: epCoord?.lng ?? null,
                            }}
                            onSelect={(addr) => {
                              form.setValue(`extraPickups.${idx}.addressLine`, addr.addressLine, {
                                shouldDirty: true,
                              });
                              form.setValue(`extraPickups.${idx}.suburb`, addr.suburb, {
                                shouldDirty: true,
                              });
                              form.setValue(`extraPickups.${idx}.state`, addr.state, {
                                shouldDirty: true,
                              });
                              form.setValue(`extraPickups.${idx}.postcode`, addr.postcode, {
                                shouldDirty: true,
                              });
                              if (typeof addr.lat === 'number' && typeof addr.lng === 'number') {
                                setPinnedStopCoord(
                                  `extra-pickup-${idx}`,
                                  { lat: addr.lat, lng: addr.lng },
                                  makeStopAddressKey(addr.state, addr.postcode, addr.suburb),
                                );
                              }
                            }}
                          />
                        ) : null}
                        <AuLocalityPicker
                          state={epState}
                          allowedStates={enabledStateCodes}
                          selectedLabel={formatAuLocalityLabel(ep?.suburb, epState, ep?.postcode)}
                          placeholder={t('jobs.wizard.searchPickupPlaceholder', {
                            suburb: getStateStopDefaults(epState).pickupSuburb,
                            postcode: getStateStopDefaults(epState).pickupPostcode,
                            defaultValue:
                              'Search pickup suburb or postcode (e.g. {{suburb}} or {{postcode}})…',
                          })}
                          onSelect={(loc) => {
                            form.setValue(`extraPickups.${idx}.suburb`, loc.suburb, {
                              shouldDirty: true,
                            });
                            form.setValue(`extraPickups.${idx}.state`, loc.state, {
                              shouldDirty: true,
                            });
                            form.setValue(`extraPickups.${idx}.postcode`, loc.postcode, {
                              shouldDirty: true,
                            });
                            setPinnedStopCoord(
                              `extra-pickup-${idx}`,
                              { lat: loc.lat, lng: loc.lng },
                              makeStopAddressKey(loc.state, loc.postcode, loc.suburb),
                            );
                          }}
                        />
                        <Field
                          label={t('jobs.wizard.streetAddressLabel', {
                            defaultValue: 'Street address',
                          })}
                          required
                          placeholder={`e.g. ${getStateStopDefaults(epState).pickupAddressLine}`}
                          {...form.register(`extraPickups.${idx}.addressLine` as const)}
                        />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <Field
                            label={t('jobs.wizard.suburbLabel', { defaultValue: 'Suburb' })}
                            required
                            placeholder={getStateStopDefaults(epState).pickupSuburb}
                            {...form.register(`extraPickups.${idx}.suburb` as const)}
                          />
                          <Select
                            label={t('jobs.wizard.stateLabel', { defaultValue: 'State' })}
                            value={epState}
                            {...form.register(`extraPickups.${idx}.state` as const)}
                          >
                            {AU_STATE_OPTIONS.map((st) => {
                              const disabled =
                                enabledStateCodes != null &&
                                !enabledStateCodes.has(st.code) &&
                                epState !== st.code;
                              return (
                                <option key={st.code} value={st.code} disabled={disabled}>
                                  {st.label}
                                  {disabled
                                    ? t('jobs.wizard.comingSoonSuffix', {
                                        defaultValue: ' (Coming soon)',
                                      })
                                    : ''}
                                </option>
                              );
                            })}
                          </Select>
                          <Field
                            label={t('jobs.wizard.postcodeLabel', { defaultValue: 'Postcode' })}
                            required
                            inputMode="numeric"
                            maxLength={4}
                            placeholder={getStateStopDefaults(epState).pickupPostcode}
                            {...form.register(`extraPickups.${idx}.postcode` as const)}
                          />
                        </div>
                      </div>
                    );
                  })}

                  {extraDropoffsArray.fields.map((field, idx) => {
                    const ed = extraDropoffs[idx];
                    const edState = ed?.state || dropoffState;
                    const edRawCoord = stopCoords[`extra-dropoff-${idx}`];
                    const edCoord =
                      edRawCoord &&
                      edRawCoord.addressKey ===
                        makeStopAddressKey(edState, ed?.postcode || '', ed?.suburb || '')
                        ? edRawCoord
                        : undefined;
                    return (
                      <div
                        key={field.id}
                        className="rounded-clox-sm border border-clox-border bg-clox-surface-alt p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-clox-ink">
                            {t('jobs.wizard.extraDeliveryTitle', {
                              num: idx + 2,
                              defaultValue: 'Extra Delivery #{{num}}',
                            })}
                          </span>
                          <button
                            type="button"
                            onClick={() => extraDropoffsArray.remove(idx)}
                            className="inline-flex items-center gap-1 text-xs text-rose-600 hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" />{' '}
                            {t('jobs.wizard.removeStop', { defaultValue: 'Remove' })}
                          </button>
                        </div>
                        {!guest ? (
                          <SenderSavedAddressPicker
                            role="DROPOFF"
                            addresses={savedAddresses}
                            allowedStates={enabledStateCodes}
                            currentAddress={{
                              addressLine: ed?.addressLine || '',
                              suburb: ed?.suburb || '',
                              state: edState,
                              postcode: ed?.postcode || '',
                              lat: edCoord?.lat ?? null,
                              lng: edCoord?.lng ?? null,
                              contactName: ed?.receiverName || undefined,
                              contactEmail: ed?.receiverEmail || undefined,
                            }}
                            onSelect={(addr) => {
                              form.setValue(`extraDropoffs.${idx}.addressLine`, addr.addressLine, {
                                shouldDirty: true,
                              });
                              form.setValue(`extraDropoffs.${idx}.suburb`, addr.suburb, {
                                shouldDirty: true,
                              });
                              form.setValue(`extraDropoffs.${idx}.state`, addr.state, {
                                shouldDirty: true,
                              });
                              form.setValue(`extraDropoffs.${idx}.postcode`, addr.postcode, {
                                shouldDirty: true,
                              });
                              if (typeof addr.lat === 'number' && typeof addr.lng === 'number') {
                                setPinnedStopCoord(
                                  `extra-dropoff-${idx}`,
                                  { lat: addr.lat, lng: addr.lng },
                                  makeStopAddressKey(addr.state, addr.postcode, addr.suburb),
                                );
                              }
                              if (
                                addr.defaultContactName &&
                                !form.getValues(`extraDropoffs.${idx}.receiverName`)
                              ) {
                                form.setValue(
                                  `extraDropoffs.${idx}.receiverName`,
                                  addr.defaultContactName,
                                  { shouldDirty: true },
                                );
                              }
                              if (
                                addr.defaultContactEmail &&
                                !form.getValues(`extraDropoffs.${idx}.receiverEmail`)
                              ) {
                                form.setValue(
                                  `extraDropoffs.${idx}.receiverEmail`,
                                  addr.defaultContactEmail,
                                  { shouldDirty: true },
                                );
                              }
                            }}
                          />
                        ) : null}
                        <AuLocalityPicker
                          state={edState}
                          allowedStates={enabledStateCodes}
                          selectedLabel={formatAuLocalityLabel(ed?.suburb, edState, ed?.postcode)}
                          placeholder={t('jobs.wizard.searchDeliveryPlaceholder', {
                            suburb: getStateStopDefaults(edState).dropoffSuburb,
                            postcode: getStateStopDefaults(edState).dropoffPostcode,
                            defaultValue:
                              'Search delivery suburb or postcode (e.g. {{suburb}} or {{postcode}})…',
                          })}
                          onSelect={(loc) => {
                            form.setValue(`extraDropoffs.${idx}.suburb`, loc.suburb, {
                              shouldDirty: true,
                            });
                            form.setValue(`extraDropoffs.${idx}.state`, loc.state, {
                              shouldDirty: true,
                            });
                            form.setValue(`extraDropoffs.${idx}.postcode`, loc.postcode, {
                              shouldDirty: true,
                            });
                            setPinnedStopCoord(
                              `extra-dropoff-${idx}`,
                              { lat: loc.lat, lng: loc.lng },
                              makeStopAddressKey(loc.state, loc.postcode, loc.suburb),
                            );
                          }}
                        />
                        <Field
                          label={t('jobs.wizard.streetAddressLabel', {
                            defaultValue: 'Street address',
                          })}
                          required
                          placeholder={`e.g. ${getStateStopDefaults(edState).dropoffAddressLine}`}
                          {...form.register(`extraDropoffs.${idx}.addressLine` as const)}
                        />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <Field
                            label={t('jobs.wizard.suburbLabel', { defaultValue: 'Suburb' })}
                            required
                            placeholder={getStateStopDefaults(edState).dropoffSuburb}
                            {...form.register(`extraDropoffs.${idx}.suburb` as const)}
                          />
                          <Select
                            label={t('jobs.wizard.stateLabel', { defaultValue: 'State' })}
                            value={edState}
                            {...form.register(`extraDropoffs.${idx}.state` as const)}
                          >
                            {AU_STATE_OPTIONS.map((st) => {
                              const disabled =
                                enabledStateCodes != null &&
                                !enabledStateCodes.has(st.code) &&
                                edState !== st.code;
                              return (
                                <option key={st.code} value={st.code} disabled={disabled}>
                                  {st.label}
                                  {disabled
                                    ? t('jobs.wizard.comingSoonSuffix', {
                                        defaultValue: ' (Coming soon)',
                                      })
                                    : ''}
                                </option>
                              );
                            })}
                          </Select>
                          <Field
                            label={t('jobs.wizard.postcodeLabel', { defaultValue: 'Postcode' })}
                            required
                            inputMode="numeric"
                            maxLength={4}
                            placeholder={getStateStopDefaults(edState).dropoffPostcode}
                            {...form.register(`extraDropoffs.${idx}.postcode` as const)}
                          />
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={extraPickupsArray.fields.length >= MAX_EXTRA_PICKUPS}
                      onClick={() =>
                        extraPickupsArray.append({
                          addressLine: '',
                          suburb: '',
                          state: pickupState,
                          postcode: '',
                        })
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />{' '}
                      {t('jobs.wizard.addPickupBtn', { defaultValue: 'Add pickup (max 3 total)' })}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={extraDropoffsArray.fields.length >= MAX_EXTRA_DROPOFFS}
                      onClick={() =>
                        extraDropoffsArray.append({
                          addressLine: '',
                          suburb: '',
                          state: dropoffState,
                          postcode: '',
                        })
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />{' '}
                      {t('jobs.wizard.addDeliveryBtn', { defaultValue: 'Add delivery' })}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Live road distance & optional map preview */}
            {routeLoading ? (
              <p className="inline-flex items-center gap-1.5 text-xs text-clox-mute">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-clox-orange" />{' '}
                {t('jobs.wizard.calculatingDistance', {
                  defaultValue: 'Calculating road distance…',
                })}
              </p>
            ) : routeError ? (
              <Notice tone="warn" className="text-xs">
                {routeError}
              </Notice>
            ) : routeEstimate ? (
              <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-clox-ink">
                      {t('jobs.wizard.roadDistance', {
                        km: routeEstimate.distanceKm,
                        defaultValue: 'Road distance: {{km}} km',
                      })}
                    </span>
                    <span className="text-clox-mute">
                      · {formatRouteDuration(routeEstimate.durationMinutes)}
                    </span>
                    {routeEstimate.hasToll ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                        {t('jobs.wizard.tollRoadBadge', { defaultValue: 'Toll road' })}
                      </span>
                    ) : null}
                  </div>
                  {routePreviewStops.length >= 2 ? (
                    <button
                      type="button"
                      onClick={() => setShowRouteMap((v) => !v)}
                      className="font-semibold text-clox-orange hover:underline"
                    >
                      {showRouteMap
                        ? t('jobs.wizard.hideMap', { defaultValue: 'Hide map' })
                        : t('jobs.wizard.viewRouteMap', { defaultValue: 'View route map' })}
                    </button>
                  ) : null}
                </div>
                {showRouteMap && routePreviewStops.length >= 2 ? (
                  <div className="mt-3 overflow-hidden rounded-clox-sm border border-clox-border">
                    <RouteMap
                      encodedPolyline={routeEstimate?.encodedPolyline ?? null}
                      stops={routePreviewStops}
                      showLegend
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ==================== Q4: PICKUP TIMING ==================== */}
        {stepId === 'timing' ? (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-semibold text-clox-ink mb-2">
                {t('jobs.wizard.quickPickHeading', { defaultValue: 'Quick pick' })}
              </p>
              <div className="flex flex-wrap gap-2">
                {(() => {
                  const presets: Array<{ id: PickupTimingPreset; label: string }> = [
                    { id: 'asap', label: t('jobs.wizard.presetAsap', { defaultValue: 'ASAP (+1h)' }) },
                    { id: 'today', label: t('jobs.wizard.presetToday', { defaultValue: 'Today (+2h)' }) },
                    { id: 'tomorrow', label: t('jobs.wizard.presetTomorrow', { defaultValue: 'Tomorrow 8am' }) },
                    {
                      id: 'next_business_day',
                      label: t('jobs.wizard.presetNextBusinessDay', {
                        defaultValue: 'Next business day',
                      }),
                    },
                  ];
                  const activePresetId =
                    presets.find((p) => pickupAt === pickupPresetDatetimeLocal(p.id, pickupState))
                      ?.id ?? null;
                  return presets.map((preset) => {
                    const presetVal = pickupPresetDatetimeLocal(preset.id, pickupState);
                    const isActive = activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          form.setValue('pickupAt', presetVal, {
                            shouldDirty: true,
                          });
                        }}
                        className={cn(
                          'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition',
                          isActive
                            ? 'border-clox-orange bg-clox-orange text-white'
                            : 'border-clox-border bg-clox-surface text-clox-ink hover:border-clox-orange hover:text-clox-orange',
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  });
                })()}
              </div>
            </div>

            <div className="space-y-2">
              <Field
                type="datetime-local"
                label={t('jobs.wizard.pickupDateTimeLabel', {
                  state: pickupState,
                  defaultValue: 'Pickup date & time ({{state}} local time · AM/PM)',
                })}
                required
                min={minDatetimeLocalValue(pickupState)}
                {...form.register('pickupAt')}
              />
              {pickupAt && pickupAt.includes('T') ? (() => {
                const [datePart, timePart] = pickupAt.split('T');
                const [hStr, mStr] = (timePart ?? '08:00').split(':');
                const h = Number(hStr);
                const isPm = Number.isFinite(h) && h >= 12;
                const h12 = Number.isFinite(h) ? (h % 12 === 0 ? 12 : h % 12) : 8;
                const toggleMeridiem = (wantPm: boolean) => {
                  if (!Number.isFinite(h)) return;
                  let nextH = h;
                  if (wantPm && h < 12) nextH = h + 12;
                  if (!wantPm && h >= 12) nextH = h - 12;
                  form.setValue(
                    'pickupAt',
                    `${datePart}T${String(nextH).padStart(2, '0')}:${mStr ?? '00'}`,
                    { shouldDirty: true },
                  );
                };
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/60 px-3 py-2 text-xs">
                    <span className="text-clox-mute">
                      {t('jobs.wizard.selectedTimePrefix', { defaultValue: 'Selected time:' })}{' '}
                      <strong className="font-semibold text-clox-ink">
                        {h12}:{mStr ?? '00'}{' '}
                        {isPm
                          ? t('jobs.wizard.pm', { defaultValue: 'PM' })
                          : t('jobs.wizard.am', { defaultValue: 'AM' })}{' '}
                        ({pickupState})
                      </strong>
                    </span>
                    <div className="inline-flex overflow-hidden rounded-full border border-clox-border bg-clox-surface">
                      <button
                        type="button"
                        onClick={() => toggleMeridiem(false)}
                        className={cn(
                          'px-2.5 py-0.5 text-[11px] font-semibold transition',
                          !isPm ? 'bg-clox-orange text-white' : 'text-clox-mute hover:text-clox-ink',
                        )}
                      >
                        {t('jobs.wizard.am', { defaultValue: 'AM' })}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleMeridiem(true)}
                        className={cn(
                          'px-2.5 py-0.5 text-[11px] font-semibold transition',
                          isPm ? 'bg-clox-orange text-white' : 'text-clox-mute hover:text-clox-ink',
                        )}
                      >
                        {t('jobs.wizard.pm', { defaultValue: 'PM' })}
                      </button>
                    </div>
                  </div>
                );
              })() : null}
            </div>

            {/* Estimated Loading & Unloading Time */}
            {(() => {
              const handlingTimeOptions = [
                {
                  value: 'Under 30 mins',
                  label: t('jobs.wizard.handlingUnder30Mins', { defaultValue: 'Under 30 mins' }),
                },
                {
                  value: '30–60 mins',
                  label: t('jobs.wizard.handling30To60Mins', { defaultValue: '30–60 mins' }),
                },
                {
                  value: '1–2 hrs',
                  label: t('jobs.wizard.handling1To2Hrs', { defaultValue: '1–2 hrs' }),
                },
              ] as const;
              return (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
                    <p className="text-xs font-semibold text-clox-ink">
                      {t('jobs.wizard.estLoadingTimeTitle', {
                        defaultValue: 'Estimated loading time',
                      })}
                    </p>
                    <p className="mt-0.5 text-[11px] text-clox-mute">
                      {t('jobs.wizard.freePickupAllowance', {
                        mins: freeWaitPickupMinutes,
                        defaultValue: 'Free pickup allowance: {{mins}} mins',
                      })}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {handlingTimeOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setLoadingTimeEst(opt.value)}
                          className={cn(
                            'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition',
                            loadingTimeEst === opt.value
                              ? 'border-clox-orange bg-clox-orange text-white'
                              : 'border-clox-border bg-clox-surface-alt text-clox-mute hover:text-clox-ink',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
                    <p className="text-xs font-semibold text-clox-ink">
                      {t('jobs.wizard.estUnloadingTimeTitle', {
                        defaultValue: 'Estimated unloading time',
                      })}
                    </p>
                    <p className="mt-0.5 text-[11px] text-clox-mute">
                      {t('jobs.wizard.freeDropoffAllowance', {
                        mins: freeWaitDropMinutes,
                        defaultValue: 'Free drop-off allowance: {{mins}} mins',
                      })}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {handlingTimeOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setUnloadingTimeEst(opt.value)}
                          className={cn(
                            'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition',
                            unloadingTimeEst === opt.value
                              ? 'border-clox-orange bg-clox-orange text-white'
                              : 'border-clox-border bg-clox-surface-alt text-clox-mute hover:text-clox-ink',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Receiving hours branch */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-clox-ink">
                    {t('jobs.wizard.receivingHoursQuestion', {
                      defaultValue: 'Does the delivery site have strict receiving hours?',
                    })}
                  </p>
                  <p className="text-xs text-clox-mute">
                    {t('jobs.wizard.receivingHoursHelper', {
                      defaultValue: 'e.g. Warehouse or distribution centre (DC) cut-off at 2:30 PM.',
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHasReceivingHours(false)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition',
                      !hasReceivingHours
                        ? 'border-clox-orange bg-clox-orange text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute',
                    )}
                  >
                    {t('jobs.wizard.no', { defaultValue: 'No' })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setHasReceivingHours(true)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition',
                      hasReceivingHours
                        ? 'border-clox-orange bg-clox-orange text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute',
                    )}
                  >
                    {t('jobs.wizard.yesSetHours', { defaultValue: 'Yes, set hours' })}
                  </button>
                </div>
              </div>

              {hasReceivingHours ? (
                <div className="mt-3 grid grid-cols-2 gap-3 border-t border-clox-border pt-3">
                  <Field
                    type="time"
                    label={t('jobs.wizard.openFromLabel', { defaultValue: 'Open from (AM/PM)' })}
                    {...form.register('dropoffWindowStart')}
                  />
                  <Field
                    type="time"
                    label={t('jobs.wizard.closeCutoffLabel', {
                      defaultValue: 'Close / cut-off (AM/PM)',
                    })}
                    {...form.register('dropoffWindowEnd')}
                  />
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* ==================== Q5: SITE ACCESS & LOADING ==================== */}
        {stepId === 'access' ? (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-semibold text-clox-ink mb-2">
                {t('jobs.wizard.siteAccessQuestion', {
                  defaultValue:
                    '1. What kind of truck access do the pickup and delivery sites have?',
                })}
              </p>
              <div className="grid grid-cols-1 gap-2">
                {AU_SITE_ACCESS_OPTIONS.map((opt) => {
                  const selected = siteManeuverability === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        form.setValue('siteManeuverability', opt.value, { shouldDirty: true })
                      }
                      className={cn(
                        'rounded-clox-md border p-3.5 text-left transition',
                        selected
                          ? 'border-clox-orange bg-clox-orange/5 ring-1 ring-clox-orange'
                          : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-clox-ink">
                          {t(`jobs.wizard.siteAccess.${opt.value}.title`, {
                            defaultValue: opt.title,
                          })}
                        </span>
                        {selected ? <Check className="h-4 w-4 text-clox-orange" /> : null}
                      </div>
                      <p className="mt-0.5 text-xs text-clox-mute">
                        {t(`jobs.wizard.siteAccess.${opt.value}.description`, {
                          defaultValue: opt.description,
                        })}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-clox-ink mb-2">
                {t('jobs.wizard.siteLoadingQuestion', {
                  defaultValue: '2. How will the freight be loaded and unloaded?',
                })}
              </p>
              <div className="grid grid-cols-1 gap-2">
                {AU_SITE_LOADING_OPTIONS.map((opt) => {
                  const selected = siteFacility === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => form.setValue('siteFacility', opt.value, { shouldDirty: true })}
                      className={cn(
                        'rounded-clox-md border p-3.5 text-left transition',
                        selected
                          ? 'border-clox-orange bg-clox-orange/5 ring-1 ring-clox-orange'
                          : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-clox-ink">
                          {t(`jobs.wizard.siteLoading.${opt.value}.title`, {
                            defaultValue: opt.title,
                          })}
                        </span>
                        {selected ? <Check className="h-4 w-4 text-clox-orange" /> : null}
                      </div>
                      <p className="mt-0.5 text-xs text-clox-mute">
                        {t(`jobs.wizard.siteLoading.${opt.value}.description`, {
                          defaultValue: opt.description,
                        })}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Site induction Yes/No (URL is provided when accepting a bid) */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-clox-ink">
                    {t('jobs.wizard.siteInductionQuestion', {
                      defaultValue: 'Does this site require a driver induction?',
                    })}
                  </p>
                  <p className="text-xs text-clox-mute">
                    {t('jobs.wizard.siteInductionHelper', {
                      defaultValue:
                        'You don’t need the link right now — you can share it when you accept a bid.',
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHasSiteInduction(false);
                      form.setValue('requiresSiteInduction', false, { shouldDirty: true });
                    }}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition',
                      !hasSiteInduction
                        ? 'border-clox-orange bg-clox-orange text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute',
                    )}
                  >
                    {t('jobs.wizard.no', { defaultValue: 'No' })}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHasSiteInduction(true);
                      form.setValue('requiresSiteInduction', true, { shouldDirty: true });
                    }}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition',
                      hasSiteInduction
                        ? 'border-clox-orange bg-clox-orange text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute',
                    )}
                  >
                    {t('jobs.wizard.yes', { defaultValue: 'Yes' })}
                  </button>
                </div>
              </div>

              {hasSiteInduction ? (
                <p className="mt-3 border-t border-clox-border pt-2.5 text-xs text-clox-mute">
                  {t('jobs.wizard.siteInductionNote', {
                    defaultValue:
                      'Carriers will see that a site induction is required. Once you accept a bid, we’ll ask for your site induction link and send it directly to the assigned driver before pickup.',
                  })}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* ==================== Q6: RECOMMENDED TRUCK & ESTIMATE ==================== */}
        {stepId === 'truck' ? (
          <div className="space-y-5">
            {/* Hero Recommended Truck Card */}
            {effectiveVehicleSpec ? (
              <div className="rounded-clox-md border-2 border-clox-orange bg-clox-orange/5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-clox-orange text-white">
                      <Truck className="h-5 w-5" />
                    </div>
                    <div>
                      <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {effectiveVehicleClass === recommendedCode
                          ? t('jobs.wizard.recommendedForLoad', {
                              defaultValue: 'Recommended for your load',
                            })
                          : t('jobs.wizard.selectedVehicleClass', {
                              defaultValue: 'Selected vehicle class',
                            })}
                      </span>
                      <h2 className="mt-1 font-display text-lg font-bold text-clox-ink">
                        {effectiveVehicleSpec.name}{' '}
                        {showVehicleSubtitle(effectiveVehicleSpec.name, effectiveVehicleSpec.subTitle) ? (
                          <span className="text-xs font-normal text-clox-mute">
                            ({effectiveVehicleSpec.subTitle})
                          </span>
                        ) : null}
                      </h2>
                      <p className="mt-0.5 text-xs text-clox-mute">
                        {t('jobs.wizard.vehicleSpecsLine', {
                          weight: effectiveVehicleSpec.maxChargeableWeightKg.toLocaleString(),
                          length: effectiveVehicleSpec.maxLengthCm,
                          width: effectiveVehicleSpec.maxWidthCm,
                          height: effectiveVehicleSpec.maxHeightCm,
                          defaultValue:
                            'Max payload: {{weight}} kg · Bay: {{length}} × {{width}} × {{height}} cm',
                        })}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Pricing model (only ask if NOT locked by multi-stop or >250 km linehaul) */}
            {isMultiStopLockedHourly || isLinehaulLockedPerKm ? (
              <Notice tone="info" className="text-xs">
                <p className="font-semibold text-clox-ink">
                  {t('jobs.wizard.pricingModeLine', {
                    mode: isMultiStopLockedHourly
                      ? t('jobs.wizard.pricingHourlyShort', {
                          defaultValue: 'Hourly (min 4 hours)',
                        })
                      : t('jobs.wizard.pricingPerKmLinehaul', {
                          defaultValue: 'Per-km linehaul',
                        }),
                    defaultValue: 'Pricing mode: {{mode}}',
                  })}
                </p>
                <p className="mt-0.5 text-clox-mute">
                  {isMultiStopLockedHourly
                    ? t('jobs.wizard.multiStopPricingExplain', {
                        km: LINEHAUL_LOCK_KM,
                        defaultValue:
                          'Local multi-stop runs (up to {{km}} km) automatically use Hourly pricing to cover loading and wait time across stops.',
                      })
                    : t('jobs.wizard.linehaulPricingExplain', {
                        km: LINEHAUL_LOCK_KM,
                        defaultValue:
                          'Routes over {{km}} km automatically use Per-km linehaul pricing.',
                      })}
                </p>
              </Notice>
            ) : (
              <div>
                <p className="text-xs font-semibold text-clox-ink mb-2">
                  {t('jobs.wizard.howCarriersQuote', {
                    defaultValue: 'How would you like carriers to quote?',
                  })}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(
                    [
                      {
                        value: 'PER_KM' as const,
                        title: t('jobs.wizard.pricingPerKmTitle', {
                          defaultValue: 'Per-km (Fixed route)',
                        }),
                        desc: t('jobs.wizard.pricingPerKmDesc', {
                          defaultValue: 'Best for point-to-point regional & direct runs.',
                        }),
                      },
                      {
                        value: 'HOURLY' as const,
                        title: t('jobs.wizard.pricingHourlyTitle', {
                          defaultValue: 'Hourly (Min 4 hours)',
                        }),
                        desc: t('jobs.wizard.pricingHourlyDesc', {
                          defaultValue: 'Best for metro runs with flexible loading time.',
                        }),
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = pricingModel === opt.value;
                    const rec = routeEstimate?.recommendedPricingModel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          pricingManuallySelectedRef.current = true;
                          form.setValue('pricingModel', opt.value, { shouldDirty: true });
                        }}
                        className={cn(
                          'rounded-clox-md border p-3.5 text-left transition',
                          selected
                            ? 'border-clox-orange bg-clox-orange/5 ring-1 ring-clox-orange'
                            : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-clox-ink">{opt.title}</span>
                          {rec ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              {t('jobs.wizard.recommendedBadge', { defaultValue: 'Recommended' })}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-clox-mute">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* AU site-access & dock-height guardrail warnings (non-blocking) */}
            {getSiteAccessVehicleWarnings({
              vehicleClassCode: effectiveVehicleClass,
              siteManeuverability,
              siteFacility,
            }).map((warn, idx) => (
              <Notice key={idx} tone="warn" className="text-xs">
                {warn}
              </Notice>
            ))}

            {/* Live Rate Floor & Price Estimate */}
            <JobRateFloorPanel
              preview={floorPreviewQuery.data}
              loading={floorPreviewQuery.isFetching && !floorPreviewQuery.data}
              errorText={
                floorPreviewQuery.isError ? getErrorDetail(floorPreviewQuery.error) : null
              }
              fallback={
                routeEstimate?.rateFloorIncGstCents != null
                  ? {
                      exGstCents: routeEstimate.rateFloorExGstCents,
                      incGstCents: routeEstimate.rateFloorIncGstCents,
                      versionId: routeEstimate.rateFloorVersionId,
                    }
                  : null
              }
              estimateIncGstCents={routeEstimate?.estimateIncGstCents ?? null}
              senderFee={routeEstimate?.senderFee ?? null}
            />

            {routeEstimate?.estimateRange &&
            routeEstimate.estimateRange.maxIncGstCents >
              routeEstimate.estimateRange.minIncGstCents ? (
              (() => {
                const floorEx = floorPreviewQuery.data?.floorExGstCents ?? routeEstimate.rateFloorExGstCents;
                const floorInc = floorPreviewQuery.data?.floorIncGstCents ?? routeEstimate.rateFloorIncGstCents;
                const estEx = routeEstimate.estimateExGstCents;
                const estInc = routeEstimate.estimateIncGstCents;
                const hasGst =
                  estEx != null && estInc != null
                    ? Math.abs(estInc - estEx) >= 1
                    : floorEx != null && floorInc != null
                      ? Math.abs(floorInc - floorEx) >= 1
                      : true;
                return (
                  <p className="text-xs text-clox-mute">
                    {t('jobs.wizard.typicalMarketRangePrefix', {
                      defaultValue: 'Typical market range:',
                    })}{' '}
                    <strong className="text-clox-ink">
                      {hasGst
                        ? t('jobs.wizard.rangeIncGst', {
                            min: formatDollars(routeEstimate.estimateRange.minIncGstCents),
                            max: formatDollars(routeEstimate.estimateRange.maxIncGstCents),
                            defaultValue: '{{min}} – {{max}} inc GST',
                          })
                        : t('jobs.wizard.rangeNoGst', {
                            min: formatDollars(routeEstimate.estimateRange.minIncGstCents),
                            max: formatDollars(routeEstimate.estimateRange.maxIncGstCents),
                            defaultValue: '{{min}} – {{max}} (no GST)',
                          })}
                    </strong>{' '}
                    {t('jobs.wizard.typicalMarketRangeSuffix', {
                      defaultValue: '(guidance only — final price is the carrier bid you accept).',
                    })}
                  </p>
                );
              })()
            ) : null}

            {/* Optional: pick a larger vehicle class */}
            <div>
              <button
                type="button"
                onClick={() => setShowAllTruckClasses((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-clox-orange hover:underline"
              >
                <span>
                  {showAllTruckClasses
                    ? t('jobs.wizard.hideOtherVehicles', {
                        defaultValue: 'Hide other vehicle classes',
                      })
                    : t('jobs.wizard.changeVehicleClass', {
                        defaultValue: 'Change vehicle class',
                      })}
                </span>
                {showAllTruckClasses ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showAllTruckClasses ? (
                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {vehicleSpecs
                    .filter((v) => {
                      const recSpec = vehicleSpecs.find((x) => x.code === recommendedCode);
                      const weight = localChargeable ?? deadWeightKg;
                      return (
                        isVehicleClassCompatibleWithLoadTypes(v.code, loadTypes) &&
                        v.maxChargeableWeightKg >= weight &&
                        v.maxLengthCm >= cargoForRecommend.lengthCm &&
                        v.maxWidthCm >= cargoForRecommend.widthCm &&
                        v.maxHeightCm >= cargoForRecommend.heightCm &&
                        (!recSpec || v.rank >= recSpec.rank)
                      );
                    })
                    .map((v) => {
                      const selected = effectiveVehicleClass === v.code;
                      return (
                        <button
                          key={v.code}
                          type="button"
                          onClick={() => {
                            vehicleManuallySelectedRef.current = v.code !== recommendedCode;
                            form.setValue('minVehicleClass', v.code, { shouldDirty: true });
                            setShowAllTruckClasses(false);
                          }}
                          className={cn(
                            'rounded-clox-sm border p-3 text-left transition',
                            selected
                              ? 'border-clox-orange bg-clox-orange/5 ring-1 ring-clox-orange'
                              : 'border-clox-border bg-clox-surface hover:border-clox-orange/50',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-clox-ink">{v.name}</span>
                            {selected ? <Check className="h-3.5 w-3.5 text-clox-orange" /> : null}
                          </div>
                          <p className="text-[11px] text-clox-mute">
                            {t('jobs.wizard.upToKg', {
                              kg: v.maxChargeableWeightKg.toLocaleString(),
                              defaultValue: 'Up to {{kg}} kg',
                            })}
                            {showVehicleSubtitle(v.name, v.subTitle) ? ` · ${v.subTitle}` : ''}
                          </p>
                        </button>
                      );
                    })}
                </div>
              ) : null}
            </div>

            {/* Conditional Semi / B-Double trailer equipment */}
            {isTrailerEquipmentClass(effectiveVehicleClass) ? (
              <CollapsibleSection
                title={t('jobs.wizard.trailerSectionTitle', {
                  defaultValue: 'Trailer body & mezzanine floor (optional)',
                })}
                description={t('jobs.wizard.trailerSectionDesc', {
                  defaultValue:
                    'Specify trailer type if you need a Tautliner, Pantech, Drop-Deck, or Flatbed.',
                })}
                badge={
                  requiredTrailerBodyType || requiresMezzanineFloor
                    ? t('jobs.wizard.badgeConfigured', { defaultValue: 'Configured' })
                    : t('jobs.wizard.badgeOptional', { defaultValue: 'Optional' })
                }
                defaultOpen={Boolean(requiredTrailerBodyType || requiresMezzanineFloor)}
              >
                <div className="space-y-3">
                  <Select
                    label={t('jobs.wizard.trailerBodyTypeLabel', {
                      defaultValue: 'Trailer body type',
                    })}
                    value={requiredTrailerBodyType}
                    onChange={(e) =>
                      form.setValue(
                        'requiredTrailerBodyType',
                        e.target.value as '' | TrailerBodyType,
                        { shouldDirty: true },
                      )
                    }
                  >
                    <option value="">
                      {t('jobs.wizard.anySuitableTrailer', {
                        defaultValue: 'Any suitable trailer',
                      })}
                    </option>
                    {SENDER_TRAILER_BODY_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {t(`jobs.wizard.trailerBody.${opt.code}`, {
                          defaultValue: opt.label,
                        })}
                      </option>
                    ))}
                  </Select>
                  <ChoiceCheck
                    checked={requiresMezzanineFloor}
                    onChange={(e) =>
                      form.setValue('requiresMezzanineFloor', e.target.checked, {
                        shouldDirty: true,
                      })
                    }
                  >
                    <span className="text-xs font-semibold text-clox-ink">
                      {t('jobs.wizard.mezzFloorRequiredLabel', {
                        defaultValue: 'Mezzanine Floor (Mezz Decks) required',
                      })}
                    </span>
                    <span className="block text-[11px] text-clox-mute">
                      {t('jobs.wizard.mezzFloorDesc', {
                        defaultValue:
                          'Internal second steel deck for double-stacking non-crushable pallets under Australia’s 4.3 m height limit.',
                      })}
                    </span>
                  </ChoiceCheck>
                  {(() => {
                    const guidance = getPalletCapacityGuidance(effectiveVehicleClass);
                    if (!guidance) return null;
                    const clsKey = effectiveVehicleClass.trim().toUpperCase();
                    return (
                      <p className="text-[11px] text-clox-mute">
                        {t(`jobs.wizard.palletGuidance.${clsKey}`, {
                          defaultValue: guidance.summaryLine,
                        })}
                      </p>
                    );
                  })()}
                </div>
              </CollapsibleSection>
            ) : null}
          </div>
        ) : null}

        {/* ==================== Q7: RECEIVER DETAILS ==================== */}
        {stepId === 'receiver' ? (
          <div className="space-y-3">
            <Field
              label={t('jobs.wizard.receiverNameLabel', { defaultValue: 'Receiver full name' })}
              required
              placeholder={t('jobs.wizard.receiverNamePlaceholder', {
                defaultValue: 'e.g. Sarah Mitchell',
              })}
              autoComplete="name"
              {...form.register('receiverName')}
            />
            <Field
              type="tel"
              label={t('jobs.wizard.receiverPhoneLabel', {
                defaultValue: 'Receiver mobile / phone',
              })}
              required
              placeholder={t('jobs.wizard.receiverPhonePlaceholder', {
                defaultValue: '+61 400 000 000',
              })}
              autoComplete="tel"
              {...form.register('receiverPhone')}
            />
            <Field
              type="email"
              label={t('jobs.wizard.receiverEmailLabel', { defaultValue: 'Receiver email' })}
              required
              placeholder={t('jobs.wizard.receiverEmailPlaceholder', {
                defaultValue: 'receiving@company.com.au',
              })}
              hint={t('jobs.wizard.receiverEmailHint', {
                defaultValue: 'Used for live ETA updates and digital Proof of Delivery (POD).',
              })}
              autoComplete="email"
              {...form.register('receiverEmail')}
            />
            <Field
              label={t('jobs.wizard.poRefLabel', {
                defaultValue: 'PO or Consignment reference (optional)',
              })}
              placeholder={t('jobs.wizard.poRefPlaceholder', {
                defaultValue: 'e.g. PO-2026-4812',
              })}
              {...form.register('poReference')}
            />

            <CollapsibleSection
              title={t('jobs.wizard.backupReceiverTitle', {
                defaultValue: 'Backup receiver contact',
              })}
              description={t('jobs.wizard.backupReceiverDesc', {
                defaultValue: 'Optional secondary email or phone for delivery alerts.',
              })}
              badge={t('jobs.wizard.badgeOptional', { defaultValue: 'Optional' })}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Field
                  type="email"
                  label={t('jobs.wizard.altEmailLabel', { defaultValue: 'Alternate email' })}
                  placeholder={t('jobs.wizard.altEmailPlaceholder', {
                    defaultValue: 'warehouse@company.com.au',
                  })}
                  {...form.register('receiverAltEmail')}
                />
                <Field
                  type="tel"
                  label={t('jobs.wizard.altPhoneLabel', { defaultValue: 'Alternate phone' })}
                  placeholder={t('jobs.wizard.altPhonePlaceholder', {
                    defaultValue: '+61 3 9000 0000',
                  })}
                  {...form.register('receiverAltPhone')}
                />
              </div>
            </CollapsibleSection>

            {hasMultiStops && extraDropoffsArray.fields.length > 0 ? (
              <div className="mt-3 space-y-2">
                <p className="text-xs font-semibold text-clox-ink">
                  {t('jobs.wizard.extraDeliveryContactsHeading', {
                    defaultValue: 'Extra delivery contacts (optional — defaults to primary receiver)',
                  })}
                </p>
                {extraDropoffsArray.fields.map((field, idx) => (
                  <div
                    key={field.id}
                    className="rounded-clox-sm border border-clox-border bg-clox-surface-alt p-3"
                  >
                    <p className="mb-2 text-xs font-medium text-clox-ink">
                      {t('jobs.wizard.deliveryStopNum', {
                        num: idx + 2,
                        defaultValue: 'Delivery #{{num}}',
                      })}
                      {extraDropoffs[idx]?.suburb ? ` · ${extraDropoffs[idx]!.suburb}` : ''}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Field
                        label={t('jobs.wizard.extraReceiverNameLabel', {
                          defaultValue: 'Receiver name',
                        })}
                        {...form.register(`extraDropoffs.${idx}.receiverName` as const)}
                      />
                      <Field
                        type="email"
                        label={t('jobs.wizard.extraReceiverEmailLabel', {
                          defaultValue: 'Receiver email',
                        })}
                        {...form.register(`extraDropoffs.${idx}.receiverEmail` as const)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ==================== Q8: REVIEW & POST ==================== */}
        {stepId === 'review' ? (
          <div className="space-y-4">
            {/* Editable summary cards */}
            <div className="divide-y divide-clox-border rounded-clox-md border border-clox-border bg-clox-surface-alt/50">
              <div className="flex items-start justify-between gap-3 p-3.5">
                <div className="text-xs">
                  <p className="font-semibold text-clox-mute uppercase tracking-wide text-[10px]">
                    {t('jobs.wizard.reviewFreightSize', { defaultValue: 'Freight & Size' })}
                  </p>
                  <p className="mt-1 font-semibold text-clox-ink">
                    {activeTileId === 'HEAVY_GROUP'
                      ? (() => {
                          const heavyOpt = AU_HEAVY_SUB_OPTIONS.find(
                            (x) => x.parentCode === activeNonDgParent,
                          );
                          return heavyOpt
                            ? t(`jobs.wizard.heavyOptions.${heavyOpt.parentCode}.title`, {
                                defaultValue: heavyOpt.title,
                              })
                            : '';
                        })()
                      : selectedTileMeta
                        ? t(`jobs.wizard.tiles.${selectedTileMeta.id}.title`, {
                            defaultValue: selectedTileMeta.title,
                          })
                        : ''}
                    {hasDg
                      ? ` · ${t('jobs.wizard.reviewDgSuffix', {
                          defaultValue: 'Dangerous Goods (DG)',
                        })}`
                      : ''}
                  </p>
                  <p className="mt-0.5 text-clox-mute">
                    {isPalletMode && typeof unitQty === 'number' && unitQty > 0
                      ? `${
                          unitQty === 1
                            ? t('jobs.wizard.reviewPalletCountOne', {
                                count: unitQty,
                                defaultValue: '{{count}} pallet',
                              })
                            : t('jobs.wizard.reviewPalletCountMany', {
                                count: unitQty,
                                defaultValue: '{{count}} pallets',
                              })
                        } · `
                      : ''}
                    {t('jobs.wizard.reviewWeightDims', {
                      weight: deadWeightKg.toLocaleString(),
                      length: lengthCm,
                      width: widthCm,
                      height: heightCm,
                      defaultValue: '{{weight}} kg · {{length}} × {{width}} × {{height}} cm',
                    })}
                    {isPalletMode
                      ? typeof unitQty === 'number' && unitQty > 1
                        ? t('jobs.wizard.reviewTotalFootprintSuffix', {
                            defaultValue: ' (total footprint)',
                          })
                        : t('jobs.wizard.reviewPerPalletSuffix', {
                            defaultValue: ' (per pallet)',
                          })
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setStepId('what');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-clox-orange hover:underline"
                >
                  <Pencil className="h-3 w-3" /> {t('jobs.wizard.edit', { defaultValue: 'Edit' })}
                </button>
              </div>

              <div className="flex items-start justify-between gap-3 p-3.5">
                <div className="text-xs">
                  <p className="font-semibold text-clox-mute uppercase tracking-wide text-[10px]">
                    {t('jobs.wizard.reviewRoutePickupTime', {
                      defaultValue: 'Route & Pickup Time',
                    })}
                  </p>
                  <p className="mt-1 font-semibold text-clox-ink">
                    {pickupAddressLine}, {pickupSuburb} {pickupState} {pickupPostcode}
                  </p>
                  <p className="mt-0.5 text-clox-ink">
                    → {dropoffAddressLine}, {dropoffSuburb} {dropoffState} {dropoffPostcode}
                  </p>
                  <p className="mt-1 text-clox-mute">
                    {t('jobs.wizard.reviewPickupPrefix', { defaultValue: 'Pickup:' })}{' '}
                    {(() => {
                      try {
                        return (
                          formatPickupWhen(
                            fromDatetimeLocalValue(pickupAt, pickupState),
                            pickupState,
                          ) ?? pickupAt
                        );
                      } catch {
                        return pickupAt;
                      }
                    })()}
                    {routeEstimate?.distanceKm
                      ? ` · ${t('jobs.wizard.reviewDistanceKm', {
                          km: routeEstimate.distanceKm,
                          defaultValue: '{{km}} km',
                        })}`
                      : ''}
                  </p>
                  {hasReceivingHours && (dropoffWindowStart || dropoffWindowEnd) ? (
                    <p className="mt-0.5 text-clox-mute">
                      {t('jobs.wizard.reviewReceivingHours', {
                        start: dropoffWindowStart || '—',
                        end: dropoffWindowEnd || '—',
                        defaultValue: 'Receiving hours: {{start}} – {{end}}',
                      })}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setStepId('route');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-clox-orange hover:underline"
                >
                  <Pencil className="h-3 w-3" /> {t('jobs.wizard.edit', { defaultValue: 'Edit' })}
                </button>
              </div>

              <div className="flex items-start justify-between gap-3 p-3.5">
                <div className="text-xs">
                  <p className="font-semibold text-clox-mute uppercase tracking-wide text-[10px]">
                    {t('jobs.wizard.reviewSiteAccessTruck', {
                      defaultValue: 'Site Access & Truck',
                    })}
                  </p>
                  <p className="mt-1 font-semibold text-clox-ink">
                    {effectiveVehicleSpec?.name ?? effectiveVehicleClass} ·{' '}
                    {pricingModel === 'HOURLY'
                      ? t('jobs.wizard.reviewHourlyShort', {
                          defaultValue: 'Hourly (min 4 hrs)',
                        })
                      : t('jobs.wizard.reviewPerKmShort', { defaultValue: 'Per-km' })}
                  </p>
                  <p className="mt-0.5 text-clox-mute">
                    {t(`jobs.wizard.siteAccess.${siteManeuverability}.shortLabel`, {
                      defaultValue: formatManeuverabilityLabel(siteManeuverability),
                    })}{' '}
                    ·{' '}
                    {t(`jobs.wizard.siteLoading.${siteFacility}.shortLabel`, {
                      defaultValue: formatFacilityLabel(siteFacility),
                    })}
                  </p>
                  {(() => {
                    const floorEx =
                      floorPreviewQuery.data?.floorExGstCents ??
                      routeEstimate?.rateFloorExGstCents ??
                      null;
                    const floorInc =
                      floorPreviewQuery.data?.floorIncGstCents ??
                      routeEstimate?.rateFloorIncGstCents ??
                      null;
                    const estInc = routeEstimate?.estimateIncGstCents ?? null;
                    const belowFloor =
                      floorInc != null &&
                      floorInc > 0 &&
                      estInc != null &&
                      estInc > 0 &&
                      estInc < floorInc;
                    const hasRange = Boolean(
                      routeEstimate?.estimateRange &&
                        routeEstimate.estimateRange.maxIncGstCents >
                          routeEstimate.estimateRange.minIncGstCents,
                    );
                    if (!belowFloor && (estInc == null || estInc <= 0) && !hasRange) {
                      return null;
                    }
                    const exDistinct =
                      floorEx != null &&
                      floorInc != null &&
                      floorEx > 0 &&
                      Math.abs(floorEx - floorInc) >= 1;
                    const estHasGst =
                      floorEx != null && floorInc != null ? exDistinct : true;
                    return (
                      <p className="mt-0.5 text-clox-mute">
                        {belowFloor && floorInc != null ? (
                          <>
                            {t('jobs.wizard.reviewMinCarrierRatePrefix', {
                              defaultValue: 'Min carrier rate:',
                            })}{' '}
                            <strong className="text-clox-ink">
                              {exDistinct
                                ? t('jobs.wizard.reviewRateExIncGst', {
                                    ex: formatDollars(floorEx!),
                                    inc: formatDollars(floorInc),
                                    defaultValue: '{{ex}} ex GST ({{inc}} inc GST)',
                                  })
                                : estHasGst
                                  ? t('jobs.wizard.reviewRateIncGstOnly', {
                                      inc: formatDollars(floorInc),
                                      defaultValue: '{{inc}} inc GST',
                                    })
                                  : `${formatDollars(floorInc)} (no GST)`}
                            </strong>
                          </>
                        ) : estInc != null && estInc > 0 ? (
                          <>
                            {t('jobs.wizard.reviewEstimatePrefix', {
                              defaultValue: 'Typical market estimate:',
                            })}{' '}
                            <strong className="text-clox-ink">
                              {estHasGst
                                ? t('jobs.wizard.reviewRateIncGstOnly', {
                                    inc: formatDollars(estInc),
                                    defaultValue: '{{inc}} inc GST',
                                  })
                                : `${formatDollars(estInc)} (no GST)`}
                            </strong>
                          </>
                        ) : null}
                        {hasRange && routeEstimate?.estimateRange
                          ? `${belowFloor || (estInc != null && estInc > 0) ? ' · ' : ''}${
                              estHasGst
                                ? t('jobs.wizard.reviewTypicalRange', {
                                    min: formatDollars(routeEstimate.estimateRange.minIncGstCents),
                                    max: formatDollars(routeEstimate.estimateRange.maxIncGstCents),
                                    defaultValue: 'Typical range {{min}}–{{max}} inc GST',
                                  })
                                : `Typical range ${formatDollars(routeEstimate.estimateRange.minIncGstCents)}–${formatDollars(routeEstimate.estimateRange.maxIncGstCents)} (no GST)`
                            }`
                          : ''}
                      </p>
                    );
                  })()}
                  {routeEstimate?.senderFee != null ? (
                    <p className="mt-0.5 text-[11px] text-clox-mute">
                      {(() => {
                        const feeTaxSuffix =
                          routeEstimate.estimateExGstCents != null &&
                          routeEstimate.estimateIncGstCents != null &&
                          routeEstimate.estimateExGstCents === routeEstimate.estimateIncGstCents
                            ? 'no GST'
                            : 'inc GST';
                        return routeEstimate.senderFee.feePercent > 0
                          ? routeEstimate.senderFee.mode === 'EXCLUSIVE'
                            ? routeEstimate.senderFee.feeIncGstCents > 0
                              ? t('jobs.wizard.reviewFeeExclusiveWithAmt', {
                                  feePercent: routeEstimate.senderFee.feePercent,
                                  fee: formatDollars(routeEstimate.senderFee.feeIncGstCents),
                                  taxSuffix: feeTaxSuffix,
                                  defaultValue:
                                    'Platform fee: {{feePercent}}% added at checkout (est. {{fee}} {{taxSuffix}} on this estimate).',
                                })
                              : t('jobs.wizard.reviewFeeExclusive', {
                                  feePercent: routeEstimate.senderFee.feePercent,
                                  defaultValue:
                                    'Platform fee: {{feePercent}}% added to the accepted bid at checkout.',
                                })
                            : t('jobs.wizard.reviewFeeInclusive', {
                                feePercent: routeEstimate.senderFee.feePercent,
                                defaultValue:
                                  'Platform fee: {{feePercent}}% included in listed prices (no extra fee at checkout).',
                              })
                          : t('jobs.wizard.reviewFeeNone', {
                              defaultValue: 'Platform fee: none.',
                            });
                      })()}
                    </p>
                  ) : null}
                  {hasSiteInduction ? (
                    <p className="mt-0.5 text-clox-mute">
                      {t('jobs.wizard.reviewSiteInductionRequired', {
                        defaultValue: 'Site induction: Required (link shared when you accept a bid)',
                      })}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setStepId('truck');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-clox-orange hover:underline"
                >
                  <Pencil className="h-3 w-3" /> {t('jobs.wizard.edit', { defaultValue: 'Edit' })}
                </button>
              </div>

              <div className="flex items-start justify-between gap-3 p-3.5">
                <div className="text-xs">
                  <p className="font-semibold text-clox-mute uppercase tracking-wide text-[10px]">
                    {t('jobs.wizard.reviewReceiverHeading', { defaultValue: 'Receiver' })}
                  </p>
                  <p className="mt-1 font-semibold text-clox-ink">{receiverName}</p>
                  <p className="mt-0.5 text-clox-mute">
                    {receiverPhone} · {receiverEmail}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setStepId('receiver');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-clox-orange hover:underline"
                >
                  <Pencil className="h-3 w-3" /> {t('jobs.wizard.edit', { defaultValue: 'Edit' })}
                </button>
              </div>
            </div>

            {/* Free waiting time */}
            <div className="flex items-start gap-2.5 rounded-clox-md border border-clox-border bg-clox-surface-alt p-3.5 text-xs">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-clox-orange" />
              <p className="text-clox-ink">
                <strong>
                  {t('jobs.wizard.freeLoadingTimeTitle', {
                    defaultValue: 'Free loading time included:',
                  })}
                </strong>{' '}
                {t('jobs.wizard.freeLoadingTimeBody', {
                  pickupMins: freeWaitPickupMinutes,
                  dropMins: freeWaitDropMinutes,
                  defaultValue:
                    '{{pickupMins}} mins at pickup · {{dropMins}} mins at drop-off. Waiting beyond this is approved by you before any surcharge applies.',
                })}
              </p>
            </div>

            {/* Accuracy declaration (Chain of Responsibility) */}
            <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
              <ChoiceCheck
                checked={Boolean(siteDisclaimerAccepted)}
                onChange={(e) => {
                  form.setValue('siteDisclaimerAccepted', e.target.checked, { shouldDirty: true });
                  if (e.target.checked) setStepError(null);
                }}
              >
                <span className="text-xs font-medium text-clox-ink">
                  {t('jobs.wizard.accuracyDeclaration', {
                    defaultValue:
                      'I confirm the freight type, weight, dimensions, and site access details are accurate. Incorrect details may result in futile trip or waiting charges.',
                  })}
                </span>
              </ChoiceCheck>
            </div>

            {/* What happens next */}
            {!isEdit ? (
              <Notice
                tone="info"
                title={t('jobs.wizard.whatHappensNext', { defaultValue: 'What happens next?' })}
                className="text-xs"
              >
                {guest
                  ? t('jobs.wizard.guestNextFlow', {
                      defaultValue:
                        'Create your free CLOX account & verify your email → CLOX reviews & approves your account → Verified Australian carriers bid → You choose a bid & pay via Protected Payment Hold → Live tracking & digital Proof of Delivery (POD). Your job is saved safely in this browser until then.',
                    })
                  : t('jobs.wizard.senderNextFlow', {
                      defaultValue:
                        'Post job → Verified Australian carriers bid → You choose a bid & pay via Protected Payment Hold → Live tracking & digital Proof of Delivery (POD).',
                    })}
              </Notice>
            ) : null}
          </div>
        ) : null}

        {stepError ? (
          <Notice tone="error" className="mt-4 text-xs">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{stepError}</span>
            </div>
          </Notice>
        ) : null}

        {/* Navigation Footer */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-clox-border pt-4">
          {currentStepIndex > 0 ? (
            <Button type="button" variant="secondary" onClick={handleBack}>
              <ArrowLeft className="h-4 w-4" />
              {t('back', { defaultValue: 'Back' })}
            </Button>
          ) : (
            <span />
          )}

          {stepId === 'review' ? (
            guest ? (
              <Button type="button" onClick={handleContinueToRegister}>
                {t('jobs.wizard.continueRegisterPost', {
                  defaultValue: 'Continue to Register & Post',
                })}
                <ArrowRight className="h-4 w-4" />
              </Button>
            ) : isEdit ? (
              <Button
                type="button"
                disabled={senderSubmitMutation.isPending}
                onClick={() => {
                  if (!validateAllStepsOrJump()) return;
                  senderSubmitMutation.mutate(false);
                }}
              >
                {senderSubmitMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t('saving', { defaultValue: 'Saving…' })}</span>
                  </>
                ) : (
                  <>
                    <span>{t('jobs.wizard.saveChanges', { defaultValue: 'Save changes' })}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={senderSubmitMutation.isPending}
                  onClick={() => {
                    if (!validateAllStepsOrJump()) return;
                    senderSubmitMutation.mutate(false);
                  }}
                >
                  {t('jobs.wizard.saveDraft', { defaultValue: 'Save draft' })}
                </Button>
                <Button
                  type="button"
                  disabled={senderSubmitMutation.isPending}
                  onClick={() => {
                    if (!validateAllStepsOrJump()) return;
                    senderSubmitMutation.mutate(true);
                  }}
                >
                  {senderSubmitMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{t('jobs.wizard.posting', { defaultValue: 'Posting…' })}</span>
                    </>
                  ) : (
                    <>
                      <span>{t('jobs.wizard.postJob', { defaultValue: 'Post job' })}</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>
              </div>
            )
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {isEdit ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={senderSubmitMutation.isPending}
                  onClick={() => {
                    if (!validateAllStepsOrJump()) return;
                    senderSubmitMutation.mutate(false);
                  }}
                >
                  {senderSubmitMutation.isPending
                    ? t('saving', { defaultValue: 'Saving…' })
                    : t('jobs.wizard.saveChanges', { defaultValue: 'Save changes' })}
                </Button>
              ) : null}
              <Button type="button" onClick={handleNext}>
                {t('continue', { defaultValue: 'Continue' })}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </div>
        </div>

        {/* Desktop right-hand sticky connected-dot stepper */}
        <aside
          aria-label={t('jobs.wizard.stepsNavLabel', { defaultValue: 'Job creation steps' })}
          className="hidden lg:sticky lg:top-20 lg:block"
        >
          <div className="rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-clox-border/70 pb-2.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-clox-mute">
                {t('jobs.wizard.stepsRailTitle', { defaultValue: 'Job steps' })}
              </span>
              <span className="font-mono text-[11px] font-semibold text-clox-ink">
                {currentStepIndex + 1}/{GUEST_POST_STEPS.length}
              </span>
            </div>
            <ol className="relative">
              {GUEST_POST_STEPS.map((s, idx) => {
                const isCurrent = idx === currentStepIndex;
                const isVisited = idx <= farthestStepIdx;
                const isCompleted = isVisited && !isCurrent;
                const isLast = idx === GUEST_POST_STEPS.length - 1;
                const summary = isVisited && !isCurrent ? getStepSummary(s.id) : null;
                const stepLabel = t(`jobs.wizard.steps.${s.id}.shortLabel`, {
                  defaultValue: s.shortLabel,
                });

                return (
                  <li key={s.id} className="relative flex items-stretch">
                    {/* Vertical connector line between dots */}
                    {!isLast ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'pointer-events-none absolute left-[17px] top-8 -bottom-2.5 w-0.5 transition-colors',
                          idx < farthestStepIdx ? 'bg-emerald-500/70' : 'bg-clox-border',
                        )}
                      />
                    ) : null}

                    <button
                      type="button"
                      onClick={() => handleJumpToStep(s.id)}
                      aria-current={isCurrent ? 'step' : undefined}
                      className={cn(
                        'group relative flex w-full items-start gap-3 rounded-lg px-1.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange',
                        isCurrent
                          ? 'bg-clox-orange/5'
                          : isVisited
                            ? 'hover:bg-clox-surface-alt'
                            : 'opacity-75 hover:bg-clox-surface-alt/60 hover:opacity-100',
                      )}
                    >
                      <span
                        className={cn(
                          'relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition',
                          isCurrent
                            ? 'clox-step-ripple bg-clox-orange text-white ring-4 ring-clox-orange/15'
                            : isCompleted
                              ? 'bg-emerald-600 text-white group-hover:bg-emerald-700'
                              : 'border-2 border-clox-border bg-clox-surface text-clox-mute group-hover:border-clox-orange/60',
                        )}
                      >
                        {isCompleted ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block truncate text-xs leading-snug',
                            isCurrent
                              ? 'font-semibold text-clox-orange'
                              : isVisited
                                ? 'font-medium text-clox-ink group-hover:text-clox-orange'
                                : 'font-medium text-clox-mute',
                          )}
                        >
                          {stepLabel}
                        </span>
                        {summary ? (
                          <span className="mt-0.5 block truncate text-[11px] text-clox-mute">
                            {summary}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
