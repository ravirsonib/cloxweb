import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, FileText, ShieldCheck } from 'lucide-react';
import { z } from 'zod';
import {
  checkFleetDriversBid,
  getErrorDetail,
  getMarketBoard,
  getVehicleClassesMeta,
  isAxiosError,
  listCarrierDrivers,
  listCarrierVehicles,
  listTripExceptions,
  openDocumentContent,
  previewBidMinimum,
  submitBid,
  suggestFleetAssetsForJob,
  withdrawProposalByJobId,
  type MarketBoardJob,
} from '@/lib/api';
import {
  formatManeuverabilityLabel,
  formatFacilityLabel,
} from './jobs-pages';
import { formatDateTime, formatLocationDateTime } from '@/lib/datetime';
import {
  getDriverBlockHint,
  getFleetBlockHint,
  parseBidEligibilityError,
  summarizeDriverStatuses,
  summarizeFleetStatuses,
} from '@/lib/carrier-readiness';
import {
  formatTrailerBodyLabel,
  formatTrailerRequirementBadge,
} from '@/lib/trailer-equipment';
import {
  driverScopeShortLabel,
  isLocalDriverOnLongHaulJob,
  sortDriversForJobDistance,
} from '@/lib/driver-scope';
import {
  Button,
  DataCardList,
  Field,
  Notice,
  PaginationBar,
  Select,
  StatusFilterChips,
  StatusPill,
  ViewModeToggle,
  useClientPagination,
  useConfirm,
  useDataViewMode,
  useToast,
} from '@/components/ui';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import { cn } from '@/lib/cn';
import { formatDollars } from '@/lib/currency';
import {
  carrierDriverSelectLabel,
  carrierVehicleSelectLabel,
} from '@/lib/fleet-select-labels';
import {
  countByBucket,
  filterAndSortByBucket,
  statusAccentClass,
  type ListStatusTone,
} from '@/lib/status-list';
import {
  isDriverLicenceExpiryValid,
  isVehicleAdequateForJob,
  licenceCoversVehicleClass,
} from '@/lib/validation';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

type BidForm = {
  amountAud: number;
  etaMinutes: number;
  vehicleId: string;
  driverId: string;
};

/** Board only lists open marketplace jobs — buckets help carriers prioritise bids. */
type MarketBucket = 'available' | 'priority' | 'bid';
type MarketFilter = 'all' | MarketBucket;

const MARKET_FILTERS = [
  'all',
  'available',
  'priority',
  'bid',
] as const satisfies readonly MarketFilter[];

const MARKET_SORT: Record<MarketBucket, number> = {
  priority: 0,
  available: 1,
  bid: 2,
};

const MARKET_TONE: Record<MarketBucket, ListStatusTone> = {
  priority: 'warn',
  available: 'info',
  bid: 'ok',
};

/** Warn & confirm when carrier bid exceeds 2.5× typical market payout (typo guard). */
const OUTLIER_BID_MULTIPLIER = 2.5;

function marketBucket(job: MarketBoardJob): MarketBucket {
  if (job.marketplacePriority) return 'priority';
  if (job.alreadyBid) return 'bid';
  return 'available';
}

export function MarketBoardPage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const board = useQuery({
    queryKey: ['matching', 'board'],
    queryFn: () => getMarketBoard(),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 10_000,
  });
  const vehiclesQuery = useQuery({
    queryKey: ['carrier', 'vehicles'],
    queryFn: ({ signal }) => listCarrierVehicles({ signal }),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 10_000,
  });
  const driversQuery = useQuery({
    queryKey: ['carrier', 'drivers'],
    queryFn: ({ signal }) => listCarrierDrivers({ signal }),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 10_000,
  });
  const exceptionsQuery = useQuery({
    queryKey: ['exceptions', 'carrier'],
    queryFn: ({ signal }) => listTripExceptions({ signal }),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 5_000,
    refetchInterval: 10_000,
  });
  const vehicleClassesMeta = useQuery({
    queryKey: ['jobs', 'meta', 'vehicle-classes'],
    queryFn: () => getVehicleClassesMeta(),
    enabled: role === AppRole.TRANSPORT_COMPANY,
    staleTime: 60_000,
  });
  const dynamicRanks = vehicleClassesMeta.data?.ranks;
  const dynamicMaxChargeable = vehicleClassesMeta.data?.maxChargeableKg;
  const openExceptionsCount = useMemo(
    () =>
      (exceptionsQuery.data?.items ?? []).filter(
        (ex) => ex.status === 'AWAITING_CARRIER' || ex.status === 'OPEN',
      ).length,
    [exceptionsQuery.data?.items],
  );

  const [jobId, setJobId] = useState<string | null>(null);
  const [driverInducted, setDriverInducted] = useState(false);
  const [inductionReference, setInductionReference] = useState('');

  const [statusFilter, setStatusFilter] = useState<MarketFilter>('all');
  const [showNearMatches, setShowNearMatches] = useState(false);
  const [expandedJobIds, setExpandedJobIds] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useDataViewMode('market', 'list');
  const toast = useToast();

  const toggleJobExpanded = (id: string) => {
    setExpandedJobIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const formatVehicleClassName = (code: string | null | undefined) => {
    if (!code) return 'Any suitable vehicle';
    const hit = vehicleClassesMeta.data?.classes?.find(
      (c) => c.code.toUpperCase() === code.toUpperCase(),
    );
    if (hit?.name) return hit.name;
    return code.replace(/_/g, ' ');
  };

  const allBoardJobs = useMemo(() => {
    const seen = new Set<string>();
    const out: MarketBoardJob[] = [];
    for (const job of board.data?.jobs ?? []) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      out.push(job);
    }
    return out;
  }, [board.data?.jobs]);

  const nearMatchCount = useMemo(
    () => allBoardJobs.filter((j) => j.matchStatus === 'NEAR_MATCH').length,
    [allBoardJobs],
  );

  const marketJobs = useMemo(
    () =>
      showNearMatches
        ? allBoardJobs
        : allBoardJobs.filter((j) => j.matchStatus !== 'NEAR_MATCH'),
    [allBoardJobs, showNearMatches],
  );
  const filterCounts = useMemo(
    () => countByBucket(marketJobs, marketBucket, MARKET_FILTERS),
    [marketJobs],
  );
  const filteredJobs = useMemo(
    () => filterAndSortByBucket(marketJobs, marketBucket, statusFilter, MARKET_SORT),
    [marketJobs, statusFilter],
  );
  const {
    page,
    setPage,
    totalPages,
    pagedItems: pagedFilteredJobs,
  } = useClientPagination(filteredJobs, 10);

  const selectedJob = useMemo(
    () => marketJobs.find((j) => j.id === jobId) ?? null,
    [marketJobs, jobId],
  );

  const bidFormContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollBidTrigger, setScrollBidTrigger] = useState(0);

  useEffect(() => {
    if (scrollBidTrigger === 0 || !jobId) return;
    const raf = window.requestAnimationFrame(() => {
      bidFormContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scrollBidTrigger, jobId]);

  useEffect(() => {
    if (jobId && !marketJobs.some((j) => j.id === jobId)) {
      setJobId(null);
    }
  }, [marketJobs, jobId]);

  const activeVehicles = useMemo(
    () => (vehiclesQuery.data?.items ?? []).filter((v) => v.status === 'ACTIVE'),
    [vehiclesQuery.data?.items],
  );
  const activeDrivers = useMemo(
    () => (driversQuery.data?.items ?? []).filter((d) => d.status === 'ACTIVE'),
    [driversQuery.data?.items],
  );
  const selectableVehicles = useMemo(
    () => activeVehicles.filter((v) => v.bidAvailable !== false),
    [activeVehicles],
  );
  const selectableDrivers = useMemo(
    () => activeDrivers.filter((d) => d.bidAvailable !== false),
    [activeDrivers],
  );

  const form = useForm<BidForm>({
    resolver: zodResolver(
      z.object({
        amountAud: z.number().positive(t('validation.bidAmountPositive')),
        etaMinutes: z.number().int().min(1, t('validation.etaPositive')),
        vehicleId: z.string().uuid(t('market.errorSelectVehicle')),
        driverId: z.string().uuid(t('market.errorSelectDriver')),
      }),
    ),
    defaultValues: { amountAud: 150, etaMinutes: 90, vehicleId: '', driverId: '' },
  });

  const amountWatch = form.watch('amountAud');
  const vehicleIdWatch = form.watch('vehicleId');
  const driverIdWatch = form.watch('driverId');

  // Reset induction declaration whenever the carrier switches jobs or nominated driver
  useEffect(() => {
    setDriverInducted(false);
    setInductionReference('');
  }, [jobId, driverIdWatch]);

  /** Vehicle-aware min (same formula as submit). Falls back to board min for job min class. */
  const bidMinQuery = useQuery({
    queryKey: ['matching', 'bid-minimum', jobId, vehicleIdWatch || null],
    queryFn: () => previewBidMinimum(jobId!, vehicleIdWatch),
    enabled:
      role === AppRole.TRANSPORT_COMPANY &&
      Boolean(jobId) &&
      Boolean(vehicleIdWatch) &&
      Boolean(selectedJob) &&
      !selectedJob?.alreadyBid,
    staleTime: 10_000,
  });

  const isFixedFareRescue = Boolean(
    bidMinQuery.data?.isFixedFareRescue ?? selectedJob?.isFixedFareRescue,
  );
  const fixedRescuePayoutCents =
    bidMinQuery.data?.fixedRescuePayoutCents ??
    selectedJob?.fixedRescuePayoutCents ??
    null;
  const rescueCarrierBonusPercent =
    bidMinQuery.data?.rescueCarrierBonusPercent ??
    selectedJob?.rescueCarrierBonusPercent ??
    0;
  const minBidNetCents =
    isFixedFareRescue && fixedRescuePayoutCents != null && fixedRescuePayoutCents > 0
      ? fixedRescuePayoutCents
      : bidMinQuery.data?.minBidNetToCarrierCents != null &&
          bidMinQuery.data.minBidNetToCarrierCents > 0
        ? bidMinQuery.data.minBidNetToCarrierCents
        : selectedJob?.minBidNetToCarrierCents != null &&
            selectedJob.minBidNetToCarrierCents > 0
          ? selectedJob.minBidNetToCarrierCents
          : null;
  const minBidAud =
    minBidNetCents != null && minBidNetCents > 0
      ? Math.round(minBidNetCents) / 100
      : null;
  const isCarrierGstRegistered =
    (bidMinQuery.data?.carrierGstRegistered ?? board.data?.carrierGstRegistered) !== false;
  const taxSuffix = isCarrierGstRegistered
    ? t('market.card.incGst', { defaultValue: 'inc GST' })
    : t('market.card.noGst', { defaultValue: 'no GST' });

  // On fixed-fare rescue jobs, always keep amountAud pinned to the guaranteed rescue payout.
  // On normal jobs, only auto-clamp up to minBidAud when the carrier has not started editing.
  useEffect(() => {
    if (isFixedFareRescue && fixedRescuePayoutCents != null && fixedRescuePayoutCents > 0) {
      const fixedAud = Math.round(fixedRescuePayoutCents) / 100;
      if (Math.abs((form.getValues('amountAud') ?? 0) - fixedAud) > 1e-6) {
        form.setValue('amountAud', fixedAud, { shouldValidate: true, shouldDirty: false });
      }
      return;
    }
    if (minBidAud == null) return;
    if (form.getFieldState('amountAud').isDirty) return;
    const current = form.getValues('amountAud');
    if (!Number.isFinite(current) || current + 1e-9 < minBidAud) {
      form.setValue('amountAud', minBidAud, { shouldValidate: true, shouldDirty: false });
    }
  }, [isFixedFareRescue, fixedRescuePayoutCents, minBidAud, form]);

  const minLicences = vehicleClassesMeta.data?.minLicences;

  const driverBidCheckQuery = useQuery({
    queryKey: ['carrier', 'drivers', 'bid-check', jobId, vehicleIdWatch || null],
    queryFn: () => checkFleetDriversBid(jobId!, vehicleIdWatch || undefined),
    enabled: role === AppRole.TRANSPORT_COMPANY && Boolean(jobId),
    staleTime: 5_000,
  });

  // Fleet+ smart allocation (AC6) — non-blocking: bid composer works fine if this fails or is empty.
  const fleetSuggestQuery = useQuery({
    queryKey: ['carrier', 'fleet', 'suggest', jobId],
    queryFn: () => suggestFleetAssetsForJob(jobId!),
    enabled: role === AppRole.TRANSPORT_COMPANY && Boolean(jobId),
    staleTime: 15_000,
    retry: false,
  });

  const driverEligibilityMap = useMemo(() => {
    const map = new Map<
      string,
      {
        isEligible: boolean;
        reason?: string | null;
        code?: string | null;
        pendingLeaveWarning?: {
          scheduleEntryId: string;
          type: string;
          startAt: string;
          endAt: string;
          message: string;
        } | null;
      }
    >();
    for (const d of driverBidCheckQuery.data?.drivers ?? []) {
      map.set(d.id, {
        isEligible: d.isEligible,
        reason: d.reason,
        code: d.code,
        pendingLeaveWarning: d.pendingLeaveWarning ?? null,
      });
    }
    return map;
  }, [driverBidCheckQuery.data?.drivers]);

  const selectedVehicle = activeVehicles.find((v) => v.id === vehicleIdWatch);

  const assessDriverForBid = (
    driver: (typeof activeDrivers)[number],
    vehicleClass: string | null | undefined,
  ): { ok: boolean; reason: string } => {
    const check = driverEligibilityMap.get(driver.id);
    // When window-aware bid-check has loaded for this job, trust its schedule/window overlap result
    // so drivers busy today can still be assigned to non-overlapping future jobs (e.g. 15 days out).
    if (check) {
      if (!check.isEligible) {
        return {
          ok: false,
          reason:
            check.reason ||
            t('market.driverUnavailableScheduled', {
              defaultValue: 'Unavailable for this job window',
            }),
        };
      }
    } else if (driver.bidAvailable === false) {
      return { ok: false, reason: t('market.errorDriverBusy') };
    }
    if (!isDriverLicenceExpiryValid(driver.licenceExpiry)) {
      return {
        ok: false,
        reason: t('market.driverLicenceExpired', {
          defaultValue: 'Licence expired or missing',
        }),
      };
    }
    if (!licenceCoversVehicleClass(driver.licenceClass, vehicleClass, minLicences)) {
      return {
        ok: false,
        reason: t('market.driverLicenceMismatch', {
          licence: driver.licenceClass ?? t('dash'),
          vehicleClass: vehicleClass ?? t('dash'),
          defaultValue: 'Licence {{licence}} does not cover {{vehicleClass}}',
        }),
      };
    }
    return { ok: true, reason: '' };
  };

  const suggestedDriverId = useMemo(() => {
    const vehicleClass =
      selectedVehicle?.vehicleClass ?? selectedJob?.minVehicleClass ?? null;
    const rawPool = driverEligibilityMap.size > 0 ? activeDrivers : selectableDrivers;
    const pool = sortDriversForJobDistance(rawPool, selectedJob?.routeDistanceKm);
    const match = pool.find((d) => assessDriverForBid(d, vehicleClass).ok);
    return match?.id ?? '';
    // eslint-disable-next-line react-hooks/exhaustive-deps -- assess uses stable t/maps; deps list the inputs
  }, [
    activeDrivers,
    selectableDrivers,
    selectedVehicle?.vehicleClass,
    selectedJob?.minVehicleClass,
    selectedJob?.routeDistanceKm,
    driverEligibilityMap,
    minLicences,
  ]);

  const initializedJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedJob) {
      initializedJobIdRef.current = null;
      return;
    }
    // Only reset the bid form when switching to a different job — never wipe
    // in-progress carrier edits when the 10-second board poll refetches the same job.
    if (initializedJobIdRef.current === selectedJob.id) return;
    initializedJobIdRef.current = selectedJob.id;

    const eligibleVehicle =
      selectableVehicles.find(
        (v) =>
          isVehicleAdequateForJob(
            v.vehicleClass,
            selectedJob.minVehicleClass,
            selectedJob.chargeableWeightKg,
            dynamicRanks,
            dynamicMaxChargeable,
          ) &&
          (!selectedJob.requiresDg || Boolean(v.hasDg && v.dgDocumentId)) &&
          (!selectedJob.requiredTrailerBodyType ||
            v.trailerBodyType === selectedJob.requiredTrailerBodyType) &&
          (!selectedJob.requiresMezzanineFloor || Boolean(v.hasMezzanineFloor)),
      ) ?? null;
    const nextVehicleId = eligibleVehicle?.id ?? '';
    const floorNetCents =
      selectedJob.minBidNetToCarrierCents != null && selectedJob.minBidNetToCarrierCents > 0
        ? selectedJob.minBidNetToCarrierCents
        : null;
    const guideNetCents =
      selectedJob.estimateNetToCarrierCents ??
      selectedJob.displayNetToCarrierCents ??
      null;
    // Start the bid box at the fair market estimate payout (clamped >= hard floor),
    // not the rock-bottom survival floor, so carriers can freely bid down or up.
    const netCents =
      guideNetCents != null && guideNetCents > 0
        ? floorNetCents != null
          ? Math.max(guideNetCents, floorNetCents)
          : guideNetCents
        : floorNetCents;
    const nextAmount =
      netCents != null && netCents > 0 ? Math.round(netCents) / 100 : 150;
    const routeMins = selectedJob.routeDurationMinutes;
    const fatigue = selectedJob.routeFatigueBreakMinutes ?? 0;
    const nextEta =
      routeMins != null && routeMins > 0
        ? Math.max(1, Math.round(routeMins + fatigue))
        : 90;
    form.reset({
      amountAud: nextAmount,
      etaMinutes: nextEta,
      vehicleId: nextVehicleId,
      driverId: '',
    });
  }, [
    selectedJob,
    selectableVehicles,
    form,
    dynamicRanks,
    dynamicMaxChargeable,
  ]);

  // Suggest a driver that matches the selected vehicle (licence + schedule + availability).
  useEffect(() => {
    if (!selectedJob || !vehicleIdWatch) return;
    const current = form.getValues('driverId');
    const currentDriver = activeDrivers.find((d) => d.id === current);
    const currentOk = currentDriver
      ? assessDriverForBid(currentDriver, selectedVehicle?.vehicleClass).ok
      : false;
    if (!currentOk && suggestedDriverId) {
      form.setValue('driverId', suggestedDriverId);
    } else if (!currentOk && !suggestedDriverId) {
      form.setValue('driverId', '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedJob,
    vehicleIdWatch,
    selectedVehicle?.vehicleClass,
    suggestedDriverId,
    driverEligibilityMap,
    form,
  ]);

  const selectedVehicleDgOk =
    !selectedJob?.requiresDg ||
    Boolean(selectedVehicle?.hasDg && selectedVehicle?.dgDocumentId);
  const selectedVehicleTrailerOk =
    !selectedJob?.requiredTrailerBodyType ||
    selectedVehicle?.trailerBodyType === selectedJob.requiredTrailerBodyType;
  const selectedVehicleMezzOk =
    !selectedJob?.requiresMezzanineFloor || Boolean(selectedVehicle?.hasMezzanineFloor);
  const jobHasTrailerEquipmentReq = Boolean(
    selectedJob?.requiredTrailerBodyType || selectedJob?.requiresMezzanineFloor,
  );
  const fleetHasMatchingEquipmentVehicle =
    !jobHasTrailerEquipmentReq ||
    activeVehicles.some(
      (v) =>
        (!selectedJob?.requiredTrailerBodyType ||
          v.trailerBodyType === selectedJob.requiredTrailerBodyType) &&
        (!selectedJob?.requiresMezzanineFloor || Boolean(v.hasMezzanineFloor)),
    );
  const vehicleEligible =
    !!selectedVehicle &&
    selectedVehicle.bidAvailable !== false &&
    selectedVehicleDgOk &&
    selectedVehicleTrailerOk &&
    selectedVehicleMezzOk &&
    isVehicleAdequateForJob(
      selectedVehicle.vehicleClass,
      selectedJob?.minVehicleClass,
      selectedJob?.chargeableWeightKg,
      dynamicRanks,
      dynamicMaxChargeable,
    );
  const selectedDriver = activeDrivers.find((d) => d.id === driverIdWatch);
  const selectedDriverAssessment = selectedDriver
    ? assessDriverForBid(selectedDriver, selectedVehicle?.vehicleClass)
    : { ok: false, reason: '' };
  const driverEligible = selectedDriverAssessment.ok;

  const bid = useMutation({
    mutationFn: (values: BidForm) => {
      if (!jobId) {
        throw new Error(t('market.errorSelectJob'));
      }
      const vehicle = activeVehicles.find((v) => v.id === values.vehicleId);
      const driver = activeDrivers.find((d) => d.id === values.driverId);
      if (
        !isVehicleAdequateForJob(
          vehicle?.vehicleClass,
          selectedJob?.minVehicleClass,
          selectedJob?.chargeableWeightKg,
          dynamicRanks,
          dynamicMaxChargeable,
        )
      ) {
        throw new Error(t('market.errorVehicleUndersize'));
      }
      if (selectedJob?.requiresDg && (!vehicle?.hasDg || !vehicle?.dgDocumentId)) {
        throw new Error(
          t('market.errorVehicleNotDg', {
            defaultValue: 'Selected vehicle does not have a Dangerous Goods (DG) document attached.',
          }),
        );
      }
      if (vehicle?.bidAvailable === false) {
        throw new Error(t('market.errorVehicleBusy'));
      }
      const driverGate = driver
        ? assessDriverForBid(driver, vehicle?.vehicleClass)
        : { ok: false, reason: t('market.errorSelectDriver') };
      if (!driverGate.ok) {
        throw new Error(driverGate.reason || t('market.errorDriverBusy'));
      }
      const payoutCents = Math.round(Number(values.amountAud) * 100);
      if (!Number.isFinite(payoutCents) || payoutCents <= 0) {
        throw new Error(t('validation.bidAmountPositive'));
      }
      if (minBidNetCents != null && payoutCents + 1e-9 < minBidNetCents) {
        throw new Error(
          t('market.bidBelowFloor', {
            defaultValue: 'Your payout cannot be below the minimum {{amount}} {{taxLabel}}',
            amount: formatDollars(minBidNetCents),
            taxLabel: taxSuffix,
          }),
        );
      }
      return submitBid({
        jobId,
        vehicleId: values.vehicleId,
        driverId: values.driverId,
        amountIncGstCents: payoutCents,
        etaMinutes: values.etaMinutes,
        dgDocumentId: selectedJob?.requiresDg ? (vehicle?.dgDocumentId ?? null) : null,
        driverInducted: selectedJob?.siteInductionUrl ? driverInducted : false,
        inductionReference:
          selectedJob?.siteInductionUrl && driverInducted
            ? inductionReference.trim() || null
            : null,
      });
    },
    onSuccess: async () => {
      toast.success(t('market.bidSubmitted'));
      initializedJobIdRef.current = null;
      form.reset({
        amountAud: 150,
        etaMinutes: 90,
        vehicleId: '',
        driverId: '',
      });
      setDriverInducted(false);
      setInductionReference('');
      setJobId(null);
      await qc.invalidateQueries({ queryKey: ['matching', 'board'] });
      await qc.invalidateQueries({ queryKey: ['carrier', 'vehicles'] });
      await qc.invalidateQueries({ queryKey: ['carrier', 'drivers'] });
    },
    onError: (err) => {
      const body = isAxiosError(err)
        ? (err.response?.data as {
            code?: string;
            message?: string | { code?: string; floorIncGstCents?: number };
            floorIncGstCents?: number;
          })
        : null;
      const nested =
        body?.message && typeof body.message === 'object' ? body.message : null;
      const code = body?.code || nested?.code;
      if (code === 'PRICE_BELOW_FLOOR' || code === 'BID_BELOW_MIN_BASE') {
        const bodyObj = body as {
          floorNetIncGstCents?: number;
          minNetIncGstCents?: number;
          floorIncGstCents?: number;
          message?: string | { floorNetIncGstCents?: number; minNetIncGstCents?: number };
        } | null;
        const nestedObj =
          bodyObj?.message && typeof bodyObj.message === 'object' ? bodyObj.message : null;
        const floorNet =
          bodyObj?.floorNetIncGstCents ??
          nestedObj?.floorNetIncGstCents ??
          bodyObj?.minNetIncGstCents ??
          nestedObj?.minNetIncGstCents ??
          minBidNetCents;
        toast.error(
          floorNet != null
            ? t('market.bidBelowFloorServer', {
                defaultValue:
                  'Server rejected this bid — your payout minimum is {{amount}} inc GST. Adjust and resubmit.',
                amount: formatDollars(floorNet),
              })
            : getErrorDetail(err),
        );
        return;
      }
      toast.error(getErrorDetail(err));
    },
  });

  const withdraw = useMutation({
    mutationFn: (targetJobId: string) => withdrawProposalByJobId(targetJobId),
    onSuccess: async () => {
      toast.success(
        t('market.bidWithdrawnSuccess', {
          defaultValue: 'Bid withdrawn successfully. Vehicle and driver have been released.',
        }),
      );
      if (jobId) setJobId(null);
      await qc.invalidateQueries({ queryKey: ['matching', 'board'] });
      await qc.invalidateQueries({ queryKey: ['carrier', 'vehicles'] });
      await qc.invalidateQueries({ queryKey: ['carrier', 'drivers'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const handleBidSubmit = (values: BidForm) => {
    if (isFixedFareRescue) {
      bid.mutate(values);
      return;
    }
    const payoutCents = Math.round(Number(values.amountAud) * 100);
    const estNetCents = selectedJob?.estimateNetToCarrierCents ?? null;
    if (
      estNetCents != null &&
      estNetCents > 0 &&
      payoutCents > Math.round(estNetCents * OUTLIER_BID_MULTIPLIER)
    ) {
      void (async () => {
        const ok = await confirm({
          title: t('market.outlierBidConfirmTitle', { defaultValue: 'Confirm unusually high bid' }),
          description: t('market.outlierBidConfirmBody', {
            defaultValue: `Your payout of {{bid}} (${taxSuffix}) is more than ${OUTLIER_BID_MULTIPLIER}× the typical market payout ({{est}}). Are you sure you want to submit this bid?`,
            bid: formatDollars(payoutCents),
            est: formatDollars(estNetCents),
          }),
          confirmLabel: t('market.submitProposal'),
        });
        if (ok) bid.mutate(values);
      })();
      return;
    }
    bid.mutate(values);
  };

  const handleWithdrawBid = (targetJobId: string) => {
    void (async () => {
      const ok = await confirm({
        title: t('confirm.withdrawBidTitle', { defaultValue: 'Withdraw Bid' }),
        description: t('confirm.withdrawBidBody', {
          defaultValue:
            'Are you sure you want to withdraw this bid? Your vehicle and driver reservation will be released immediately so they can be assigned to other jobs.',
        }),
        confirmLabel: t('market.withdrawBid', { defaultValue: 'Withdraw bid' }),
      });
      if (ok) withdraw.mutate(targetJobId);
    })();
  };

  if (role !== AppRole.TRANSPORT_COMPANY) return <Navigate to="/" replace />;
  if (board.isLoading || vehiclesQuery.isLoading || driversQuery.isLoading) {
    return <LoadingBlock label={t('market.loading')} />;
  }

  const fleetSummary = summarizeFleetStatuses(vehiclesQuery.data?.items ?? []);
  const driverSummary = summarizeDriverStatuses(driversQuery.data?.items ?? []);
  const eligibilityError = board.isError
    ? parseBidEligibilityError(board.error)
    : { isNotBidEligible: false, goNoGo: null };
  const hasFleet = activeVehicles.length > 0 && activeDrivers.length > 0;
  const boardGoNoGo = eligibilityError.goNoGo;
  const needsOpsApproval = boardGoNoGo?.opsApproved === false;
  const needsPayouts = boardGoNoGo?.connectReady === false;
  const needsFleet = boardGoNoGo?.fleetReady === false || fleetSummary.active === 0;
  const needsDrivers = boardGoNoGo?.driversReady === false || driverSummary.active === 0;
  const needsProfileOrRegions =
    boardGoNoGo?.profileComplete === false ||
    boardGoNoGo?.capabilitiesSet === false ||
    (!needsOpsApproval && !needsPayouts && !needsFleet && !needsDrivers);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink">{t('market.title')}</h1>
          <p className="mt-2 text-sm text-clox-mute">
            {board.data?.netPayoutHint ?? t('market.netPayoutHintDefault')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {typeof board.data?.carrierReliabilityScore === 'number' ? (
            <div className="flex items-center gap-2 rounded-clox-md border border-clox-border bg-clox-surface px-3 py-1.5 shadow-clox-1">
              <ShieldCheck className="h-4 w-4 text-clox-orange shrink-0" />
              <div className="text-xs">
                <span className="font-semibold text-clox-ink">
                  {board.data.carrierReliabilityScore}% {t('companies.reliabilityShort', { defaultValue: 'Reliability' })}
                </span>
                <span
                  className={cn(
                    'ml-2 font-medium',
                    board.data.carrierReliabilityScore >= 90
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : board.data.carrierReliabilityScore >= 75
                        ? 'text-sky-600 dark:text-sky-400'
                        : board.data.carrierReliabilityScore >= 60
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400',
                  )}
                >
                  {board.data.carrierReliabilityScore >= 90
                    ? `★ ${t('companies.topRated', { defaultValue: 'Top Rated Priority' })}`
                    : board.data.carrierReliabilityScore >= 75
                      ? t('companies.goodStanding', { defaultValue: 'Good Standing' })
                      : t('companies.atRiskNotice', { defaultValue: 'At-Risk Visibility' })}
                </span>
              </div>
            </div>
          ) : null}
          {(marketJobs?.length ?? 0) > 0 ? (
            <ViewModeToggle value={viewMode} onChange={setViewMode} />
          ) : null}
        </div>
      </div>
      {board.isError && eligibilityError.isNotBidEligible ? (
        <Notice
          tone="warn"
          className="mt-4"
          title={
            needsOpsApproval
              ? t('market.onboardingRequiredTitle')
              : t('carrierOnboarding.biddingPausedTitle')
          }
        >
          <p>
            {needsOpsApproval
              ? t('market.onboardingRequiredBody')
              : t('carrierOnboarding.biddingPausedBody')}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {needsOpsApproval ? <li>{t('market.onboardingRequiredHint')}</li> : null}
            {needsPayouts ? <li>{t('carrierOnboarding.readyConnectPending')}</li> : null}
            {needsFleet ? <li>{getFleetBlockHint(t, fleetSummary)}</li> : null}
            {needsDrivers ? <li>{getDriverBlockHint(t, driverSummary)}</li> : null}
            {needsProfileOrRegions && !needsOpsApproval ? (
              <li>{t('market.onboardingRequiredHint')}</li>
            ) : null}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {needsOpsApproval || needsPayouts || needsProfileOrRegions ? (
              <Link
                to="/carrier/onboarding"
                className="clox-btn clox-btn-cta inline-flex items-center text-sm"
              >
                {needsPayouts
                  ? t('carrierOnboarding.setupPayoutsCta')
                  : t('market.openOnboardingCta')}
              </Link>
            ) : null}
            {needsFleet ? (
              <Link
                to="/carrier/fleet"
                className={cn(
                  'clox-btn inline-flex items-center text-sm',
                  !needsOpsApproval && !needsPayouts && !needsProfileOrRegions
                    ? 'clox-btn-cta'
                    : 'clox-btn-secondary',
                )}
              >
                {fleetSummary.total > 0
                  ? t('carrierOnboarding.reviewFleetCta')
                  : t('carrierOnboarding.addTruckCta')}
              </Link>
            ) : null}
            {needsDrivers ? (
              <Link
                to="/carrier/drivers"
                className={cn(
                  'clox-btn inline-flex items-center text-sm',
                  !needsOpsApproval && !needsPayouts && !needsProfileOrRegions && !needsFleet
                    ? 'clox-btn-cta'
                    : 'clox-btn-secondary',
                )}
              >
                {driverSummary.total > 0
                  ? t('carrierOnboarding.reviewDriversCta')
                  : t('carrierOnboarding.addDriverCta')}
              </Link>
            ) : null}
          </div>
        </Notice>
      ) : board.isError ? (
        <Notice tone="error" className="mt-4">
          {getErrorDetail(board.error)}
        </Notice>
      ) : null}

      {openExceptionsCount > 0 ? (
        <Notice tone="warn" className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span>
            {t('market.openExceptionsNotice', {
              count: openExceptionsCount,
              defaultValue: `${openExceptionsCount} active trip issue(s) or breakdown(s) require your action.`,
            })}
          </span>
          <Link
            to="/carrier/exceptions"
            className="font-semibold text-clox-orange hover:underline shrink-0 text-xs"
          >
            {t('exceptions.viewAll', { defaultValue: 'View Exceptions →' })}
          </Link>
        </Notice>
      ) : null}

      {!eligibilityError.isNotBidEligible && !hasFleet ? (
        <Notice tone="warn" className="mt-4">
          {fleetSummary.active === 0 && driverSummary.active > 0
            ? getFleetBlockHint(t, fleetSummary)
            : driverSummary.active === 0 && fleetSummary.active > 0
              ? getDriverBlockHint(t, driverSummary)
              : t('market.errorNeedActiveFleet')}{' '}
          <Link to="/carrier/fleet" className="font-semibold text-clox-orange hover:underline">
            {t('nav.fleet')}
          </Link>
          {' · '}
          <Link to="/carrier/drivers" className="font-semibold text-clox-orange hover:underline">
            {t('nav.drivers')}
          </Link>
        </Notice>
      ) : null}

      {board.isError ? null : !allBoardJobs.length ? (
        <div className="mt-6">
          <EmptyBlock title={t('market.emptyTitle')} description={t('market.emptyHint')} />
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <StatusFilterChips
              options={MARKET_FILTERS}
              value={statusFilter}
              counts={filterCounts}
              onChange={setStatusFilter}
              getLabel={(key) => t(`market.filter.${key}`)}
              aria-label={t('market.filterLabel')}
            />
            {nearMatchCount > 0 ? (
              <button
                type="button"
                aria-pressed={showNearMatches}
                onClick={() => setShowNearMatches((v) => !v)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-semibold transition',
                  showNearMatches
                    ? 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'border-clox-border bg-clox-surface text-clox-mute hover:border-clox-orange hover:text-clox-ink',
                )}
              >
                {showNearMatches
                  ? `Showing near-match jobs (${nearMatchCount})`
                  : `Show near-match jobs (${nearMatchCount})`}
              </button>
            ) : null}
          </div>

          {filteredJobs.length === 0 ? (
            <div className="mt-6 rounded-clox-md border border-clox-border bg-clox-surface p-5 text-sm text-clox-mute">
              <p>
                {!showNearMatches && nearMatchCount > 0
                  ? `No bid-ready jobs match your current active fleet and drivers right now. ${nearMatchCount} near-match job(s) are available in your region.`
                  : t('market.emptyFilter')}
              </p>
              {!showNearMatches && nearMatchCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowNearMatches(true)}
                  className="mt-2 text-xs font-semibold text-clox-orange hover:underline"
                >
                  View near-match jobs ({nearMatchCount}) →
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <DataCardList
                className="mt-6"
                items={pagedFilteredJobs}
                getKey={(j) => j.id}
                mode={viewMode}
                renderItem={(j) => {
                  const bucket = marketBucket(j);
                  const tone = MARKET_TONE[bucket];
                  const selected = jobId === j.id;
                  const netPayoutCents =
                    j.alreadyBid && j.myNetToCarrierCents != null
                      ? j.myNetToCarrierCents
                      : (j.displayNetToCarrierCents ?? j.estimateNetToCarrierCents);
                  const netExGstCents =
                    netPayoutCents != null ? Math.round(netPayoutCents / 1.1) : null;
                  const unitRateLabel =
                    netPayoutCents != null &&
                    j.pricingModel === 'PER_KM' &&
                    j.routeDistanceKm != null &&
                    j.routeDistanceKm > 0
                      ? `$${(netPayoutCents / 100 / j.routeDistanceKm).toFixed(2)}/km`
                      : netPayoutCents != null &&
                          j.pricingModel === 'HOURLY' &&
                          j.billableHours != null &&
                          j.billableHours > 0
                        ? `$${(netPayoutCents / 100 / j.billableHours).toFixed(2)}/hr`
                        : null;
                  const isNearMatch = j.matchStatus === 'NEAR_MATCH';
                  const isExpanded = Boolean(expandedJobIds[j.id]);
                  const pickupStop = j.stops?.find((s) => s.stopType === 'PICKUP');
                  const dropoffStop = [...(j.stops ?? [])].reverse().find((s) => s.stopType === 'DROPOFF');
                  const originLabel = pickupStop?.suburb
                    ? `${pickupStop.suburb}${pickupStop.state ? `, ${pickupStop.state}` : ''}`
                    : (j.title?.split('→')[0]?.trim() || 'Origin');
                  const destinationLabel = dropoffStop?.suburb
                    ? `${dropoffStop.suburb}${dropoffStop.state ? `, ${dropoffStop.state}` : ''}`
                    : (j.title?.split('→')[1]?.trim() || 'Destination');
                  const toggleCardDetails = () => {
                    setExpandedJobIds((prev) => ({ ...prev, [j.id]: !prev[j.id] }));
                    if (!isNearMatch) setJobId(j.id);
                  };
                  return (
                    <div className="space-y-3">
                    <div
                      role="button"
                      tabIndex={0}
                      className={cn(
                        'h-full w-full rounded-clox-md border bg-clox-surface p-4 text-left shadow-clox-1 transition-all duration-150',
                        statusAccentClass(isNearMatch ? 'neutral' : tone),
                        isNearMatch
                          ? 'opacity-90 border-dashed cursor-pointer hover:border-amber-400'
                          : 'cursor-pointer hover:border-clox-orange hover:shadow-clox-2',
                        selected && !isNearMatch
                          ? 'border-clox-orange ring-2 ring-clox-orange/25'
                          : 'border-clox-border',
                      )}
                      onClick={toggleCardDetails}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleCardDetails();
                        }
                      }}
                    >
                      {/* Clean 4-field executive summary: Origin, Destination, Distance, Price */}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] sm:items-center">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-clox-faint">
                            Origin
                          </p>
                          <p className="mt-0.5 truncate font-display text-sm font-bold text-clox-ink sm:text-base">
                            {originLabel}
                          </p>
                        </div>

                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-clox-faint">
                            Destination
                          </p>
                          <p className="mt-0.5 truncate font-display text-sm font-bold text-clox-ink sm:text-base">
                            {destinationLabel}
                          </p>
                        </div>

                        <div className="sm:px-3 sm:text-right">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-clox-faint">
                            Distance
                          </p>
                          <p className="mt-0.5 font-mono text-sm font-semibold text-clox-ink">
                            {j.routeDistanceKm != null && j.routeDistanceKm > 0
                              ? `${Math.round(j.routeDistanceKm).toLocaleString()} km`
                              : '—'}
                          </p>
                        </div>

                        <div className="sm:min-w-[8.5rem] sm:text-right">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-clox-faint">
                            {j.alreadyBid
                              ? t('market.card.yourBid', { defaultValue: 'Your Bid' })
                              : t('market.card.estPayout', { defaultValue: 'Est. Payout' })}
                          </p>
                          {netPayoutCents != null ? (
                            <p className="mt-0.5 font-mono text-base font-bold text-clox-ink">
                              {formatDollars(netPayoutCents)}{' '}
                              <span className="text-[10px] font-normal text-clox-mute">
                                {taxSuffix}
                              </span>
                            </p>
                          ) : (
                            <p className="mt-0.5 font-mono text-sm text-clox-mute">—</p>
                          )}
                        </div>
                      </div>

                      {/* Expanded job details — revealed on click */}
                      {isExpanded ? (
                        <div
                          className="mt-4 space-y-3 border-t border-clox-border/80 pt-3.5 text-xs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusPill tone={isNearMatch ? 'warn' : tone}>
                                {isNearMatch
                                  ? t('market.card.nearMatch', { defaultValue: 'Near match' })
                                  : t(`market.bucket.${bucket}`)}
                              </StatusPill>
                              {j.requiresDg ? <StatusPill tone="warn">DG</StatusPill> : null}
                              {j.requiresReefer ? (
                                <StatusPill tone="info">
                                  {t('market.card.reefer', { defaultValue: 'Reefer' })}
                                </StatusPill>
                              ) : null}
                              {j.requiredTrailerBodyType ? (
                                <StatusPill tone="warn">
                                  {formatTrailerRequirementBadge(j.requiredTrailerBodyType)}
                                </StatusPill>
                              ) : null}
                              {j.requiresMezzanineFloor ? (
                                <StatusPill tone="warn">
                                  {t('market.mezzanineRequiredBadge', {
                                    defaultValue: 'Mezzanine required',
                                  })}
                                </StatusPill>
                              ) : null}
                              {j.hasSiteInduction || j.siteInductionUrl ? (
                                <StatusPill tone="info">
                                  {t('market.card.siteInductionRequired', {
                                    defaultValue: 'Site induction required',
                                  })}
                                </StatusPill>
                              ) : null}
                              {unitRateLabel ? (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-sans text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                                  {unitRateLabel}
                                </span>
                              ) : null}
                            </div>
                            {isCarrierGstRegistered && netExGstCents != null ? (
                              <span className="font-mono text-[11px] text-clox-mute">
                                {formatDollars(netExGstCents)}{' '}
                                {t('market.card.exGst', { defaultValue: 'ex GST' })}
                              </span>
                            ) : null}
                          </div>

                          {isNearMatch && j.nearMatchReason ? (
                            <div className="rounded-clox-sm border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-xs font-medium text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                              {t('market.card.missingToBid', { defaultValue: 'Missing to bid:' })}{' '}
                              {j.nearMatchReason}
                            </div>
                          ) : null}

                          <div className="grid grid-cols-1 gap-2 rounded-clox-sm bg-clox-surface-alt/60 p-3 sm:grid-cols-2">
                            <div>
                              <span className="font-semibold text-clox-ink">
                                {t('market.card.vehicleClass', { defaultValue: 'Vehicle class:' })}
                              </span>{' '}
                              <span className="text-clox-mute">
                                {formatVehicleClassName(j.minVehicleClass)}
                              </span>
                            </div>
                            <div>
                              <span className="font-semibold text-clox-ink">
                                {t('market.card.pricing', { defaultValue: 'Pricing:' })}
                              </span>{' '}
                              <span className="text-clox-mute">
                                {j.pricingModel === 'HOURLY'
                                  ? j.billableHours
                                    ? t('market.card.hourlyHours', {
                                        hours: j.billableHours,
                                        defaultValue: 'Hourly ({{hours}}h)',
                                      })
                                    : t('market.card.hourlyMin4h', { defaultValue: 'Hourly (min 4h)' })
                                  : t('market.card.perKm', { defaultValue: 'Per-km' })}
                              </span>
                            </div>
                            {j.deadWeightKg != null ? (
                              <div>
                                <span className="font-semibold text-clox-ink">
                                  {t('market.card.weight', { defaultValue: 'Weight:' })}
                                </span>{' '}
                                <span className="text-clox-mute">
                                  {j.deadWeightKg.toLocaleString()} kg
                                  {j.chargeableWeightKg != null &&
                                  j.chargeableWeightKg > j.deadWeightKg + 0.5
                                    ? ` (${t('market.card.chargeableKg', {
                                        kg: Math.round(j.chargeableWeightKg).toLocaleString(),
                                        defaultValue: 'chargeable {{kg}} kg',
                                      })})`
                                    : ''}
                                </span>
                              </div>
                            ) : null}
                            {j.pickupAt ? (
                              <div>
                                <span className="font-semibold text-clox-ink">
                                  {t('market.card.pickupTime', { defaultValue: 'Pickup time:' })}
                                </span>{' '}
                                <span className="text-clox-mute">
                                  {formatLocationDateTime(j.pickupAt, pickupStop?.state)}
                                </span>
                              </div>
                            ) : null}
                            <div>
                              <span className="font-semibold text-clox-ink">
                                {t('market.card.jobRef', { defaultValue: 'Job reference:' })}
                              </span>{' '}
                              <span className="font-mono text-clox-mute">
                                {t('market.jobRef', { id: j.id.slice(0, 8) })}
                                {j.publishedAt
                                  ? ` · ${t('market.card.postedAt', {
                                      time: formatDateTime(j.publishedAt),
                                      defaultValue: 'Posted {{time}}',
                                    })}`
                                  : ''}
                              </span>
                            </div>
                            {j.lengthCm != null && j.widthCm != null && j.heightCm != null ? (
                              <div>
                                <span className="font-semibold text-clox-ink">
                                  {t('market.card.dimensions', { defaultValue: 'Dimensions:' })}
                                </span>{' '}
                                <span className="text-clox-mute">
                                  {j.lengthCm} × {j.widthCm} × {j.heightCm} cm
                                </span>
                              </div>
                            ) : null}
                            {j.stopsSummary ? (
                              <div className="sm:col-span-2">
                                <span className="font-semibold text-clox-ink">
                                  {t('market.card.stops', { defaultValue: 'Stops:' })}
                                </span>{' '}
                                <span className="text-clox-mute">{j.stopsSummary}</span>
                              </div>
                            ) : null}
                            {(j.siteManeuverability || j.siteFacility) ? (
                              <div>
                                <span className="font-semibold text-clox-ink">
                                  {t('market.card.siteAccess', { defaultValue: 'Site access:' })}
                                </span>{' '}
                                <span className="text-clox-mute">
                                  {formatManeuverabilityLabel(j.siteManeuverability)} ·{' '}
                                  {formatFacilityLabel(j.siteFacility)}
                                </span>
                              </div>
                            ) : null}
                            {(j.dropoffWindowStart || j.dropoffWindowEnd) ? (
                              <div>
                                <span className="font-semibold text-clox-ink">
                                  {t('market.card.receivingHours', {
                                    defaultValue: 'Receiving hours:',
                                  })}
                                </span>{' '}
                                <span className="text-clox-mute">
                                  {j.dropoffWindowStart || '—'} – {j.dropoffWindowEnd || '—'}
                                </span>
                              </div>
                            ) : null}
                            {j.loadProfile?.peakOnboardKg != null ? (
                              <div>
                                <span className="font-semibold text-clox-ink">
                                  {t('market.card.peakOnboard', { defaultValue: 'Peak onboard:' })}
                                </span>{' '}
                                <span className="text-clox-mute">
                                  {j.loadProfile.peakOnboardKg.toLocaleString()} kg
                                </span>
                              </div>
                            ) : null}
                            {j.routeFatigueBreakMinutes > 0 ? (
                              <div>
                                <span className="font-semibold text-clox-ink">
                                  NHVR fatigue break:
                                </span>{' '}
                                <span className="text-clox-mute">
                                  {j.routeFatigueBreakMinutes} mins scheduled
                                </span>
                              </div>
                            ) : null}
                            {j.minBidNetToCarrierCents != null ? (
                              <div>
                                <span className="font-semibold text-clox-ink">
                                  Minimum net payout:
                                </span>{' '}
                                <span className="font-mono text-clox-mute">
                                  {formatDollars(j.minBidNetToCarrierCents)} {taxSuffix}
                                </span>
                              </div>
                            ) : null}
                          </div>

                          {j.requiresDg && j.dgDocumentId ? (
                            <div className="flex items-center justify-between gap-2 rounded-md border border-clox-border bg-clox-surface p-2 text-xs">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <FileText className="h-3.5 w-3.5 shrink-0 text-clox-orange" />
                                <span
                                  className="truncate font-medium text-clox-ink"
                                  title={j.dgDocumentFilename || undefined}
                                >
                                  {j.dgDocumentFilename ||
                                    t('market.senderDgDocLabel', {
                                      defaultValue: 'Sender DG Document (SDS)',
                                    })}
                                </span>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="shrink-0 px-2 py-0.5 text-xs font-semibold"
                                onClick={() => {
                                  void openDocumentContent(j.dgDocumentId!).catch((err) =>
                                    toast.error(getErrorDetail(err)),
                                  );
                                }}
                              >
                                {t('market.viewDoc', { defaultValue: 'View' })}
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Card footer: Show more + Bid / Near-match CTA */}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-clox-border/60 pt-2.5 text-xs">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleJobExpanded(j.id);
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-clox-mute hover:text-clox-orange"
                        >
                          <span>{isExpanded ? 'Show less' : 'Show more'}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>

                        <div className="flex items-center gap-2">
                          {isNearMatch ? (
                            <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                              <Link
                                to="/carrier/fleet"
                                className="font-semibold text-clox-orange hover:underline"
                              >
                                Manage fleet
                              </Link>
                              <span className="text-clox-faint">·</span>
                              <Link
                                to="/carrier/drivers"
                                className="font-semibold text-clox-orange hover:underline"
                              >
                                Manage drivers
                              </Link>
                            </div>
                          ) : j.alreadyBid ? (
                            <>
                              <span className="font-medium text-[var(--status-ok)]">
                                ✓ {t('market.bidPlaced', { defaultValue: 'Bid submitted' })}
                              </span>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="text-xs text-clox-error border-clox-error/40 hover:bg-clox-error/5"
                                disabled={withdraw.isPending}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleWithdrawBid(j.id);
                                }}
                              >
                                {withdraw.isPending && withdraw.variables === j.id
                                  ? t('loading')
                                  : t('market.withdrawBid', { defaultValue: 'Withdraw bid' })}
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setJobId(j.id);
                                setScrollBidTrigger((n) => n + 1);
                              }}
                            >
                              {selected ? 'Bidding below ↓' : 'Place bid'}
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                    {selected && !j.alreadyBid && selectedJob ? (
                      <div
                        ref={bidFormContainerRef}
                        className="clox-card max-w-md scroll-mt-24 p-4"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <form
                          id="market-bid-form"
                          onSubmit={form.handleSubmit(handleBidSubmit)}
                          noValidate
                        >
          <h2 className="font-display font-semibold text-clox-ink">{t('market.placeBid')}</h2>
          <p className="mb-1 mt-1 text-sm font-medium text-clox-ink">
            {selectedJob.title ?? selectedJob.id.slice(0, 8)}
          </p>
          <p className="mb-2 font-mono text-[11px] text-clox-faint">
            {t('market.jobRef', { id: selectedJob.id.slice(0, 8) })}
            {' · '}
            {t('market.minClassLine', {
              minClass: selectedJob.minVehicleClass ?? t('dash'),
            })}
            {selectedJob.lengthCm != null &&
            selectedJob.widthCm != null &&
            selectedJob.heightCm != null
              ? ` · ${selectedJob.lengthCm}×${selectedJob.widthCm}×${selectedJob.heightCm} cm`
              : ''}
            {selectedJob.deadWeightKg != null ? ` · ${selectedJob.deadWeightKg} kg` : ''}
          </p>
          {(selectedJob.siteManeuverability || selectedJob.siteFacility) && (
            <p className="mb-2 text-xs text-clox-mute">
              <span className="font-semibold text-clox-ink">
                {t('jobs.siteAccess.badge', { defaultValue: 'Site' })}:
              </span>{' '}
              {formatManeuverabilityLabel(selectedJob.siteManeuverability)} ·{' '}
              {formatFacilityLabel(selectedJob.siteFacility)}
            </p>
          )}
          {selectedJob.hasSiteInduction || selectedJob.siteInductionUrl ? (
            <div className="mb-3 rounded-clox-sm border border-clox-border bg-clox-surface-alt p-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-clox-ink">
                  {selectedJob.isShortlisted
                    ? t('jobs.induction.shortlistedBadge', {
                        defaultValue: 'Shortlisted — induction link shared',
                      })
                    : selectedJob.siteInductionMode === 'SHORTLIST_FIRST'
                      ? t('jobs.induction.shortlistFirstBoardBadge', {
                          defaultValue: 'Shortlist first — site induction',
                        })
                      : t('jobs.induction.afterAwardBadge', {
                          defaultValue: 'Induction after award',
                        })}
                </span>
                {selectedJob.isShortlisted && selectedJob.siteInductionUrl ? (
                  <a
                    href={selectedJob.siteInductionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-clox-orange hover:underline"
                  >
                    {t('jobs.induction.openLink', { defaultValue: 'Open induction link ↗' })}
                  </a>
                ) : null}
              </div>
              {!selectedJob.isShortlisted ? (
                <p className="mt-1 text-clox-mute">
                  {selectedJob.siteInductionMode === 'SHORTLIST_FIRST'
                    ? t('jobs.induction.shortlistFirstBidHint', {
                        defaultValue:
                          'Only shortlisted carriers receive the induction link. Submit your bid first — the sender will share the link if shortlisted.',
                      })
                    : t('jobs.induction.afterAwardBidHint', {
                        defaultValue:
                          'No extra steps while bidding. If you win this job, you will receive the induction link and completion deadline.',
                      })}
                </p>
              ) : selectedJob.siteInductionNotes ? (
                <p className="mt-1 text-clox-mute">{selectedJob.siteInductionNotes}</p>
              ) : null}
            </div>
          ) : null}

          {selectedJob.requiresDg && selectedJob.dgDocumentId ? (
            <div className="mb-3 rounded-clox-sm border border-clox-border bg-clox-surface-alt p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-clox-ink" title={selectedJob.dgDocumentFilename || undefined}>
                    <span className="text-clox-mute">
                      {t('market.senderDgDocLabel', {
                        defaultValue: 'Sender DG Document:',
                      })}
                    </span>{' '}
                    {selectedJob.dgDocumentFilename || 'DG Declaration'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  className="shrink-0 text-xs px-2 py-1"
                  onClick={() =>
                    void openDocumentContent(selectedJob.dgDocumentId!).catch((err) =>
                      toast.error(getErrorDetail(err)),
                    )
                  }
                >
                  {t('market.viewDoc', { defaultValue: 'View Document' })}
                </Button>
              </div>
            </div>
          ) : null}

          {fleetSuggestQuery.data &&
          (fleetSuggestQuery.data.suggestions.closest ||
            fleetSuggestQuery.data.suggestions.leastIdle ||
            fleetSuggestQuery.data.suggestions.mostProfitable) ? (
            <div className="mb-3">
              <p className="mb-1.5 text-[12.5px] font-semibold text-clox-ink">
                {t('fleetPlus.suggestions.title', { defaultValue: 'Smart suggestions' })}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['closest', fleetSuggestQuery.data.suggestions.closest, t('fleetPlus.suggestions.closest', { defaultValue: 'Closest' })],
                    ['leastIdle', fleetSuggestQuery.data.suggestions.leastIdle, t('fleetPlus.suggestions.leastIdle', { defaultValue: 'Least idle' })],
                    ['mostProfitable', fleetSuggestQuery.data.suggestions.mostProfitable, t('fleetPlus.suggestions.mostProfitable', { defaultValue: 'Most profitable' })],
                  ] as const
                ).map(([key, suggestion, label]) =>
                  suggestion ? (
                    <button
                      key={key}
                      type="button"
                      className={cn(
                        'rounded-full border px-3 py-1 text-xs font-semibold transition',
                        vehicleIdWatch === suggestion.vehicleId
                          ? 'border-clox-orange bg-clox-orange/10 text-clox-orange'
                          : 'border-clox-border bg-clox-surface text-clox-mute hover:border-clox-orange hover:text-clox-orange',
                      )}
                      title={suggestion.reason}
                      onClick={() =>
                        form.setValue('vehicleId', suggestion.vehicleId, { shouldValidate: true })
                      }
                    >
                      {label}: {suggestion.registration ?? suggestion.label ?? t('dash')}
                    </button>
                  ) : null,
                )}
              </div>
              <p className="mt-1 text-[11px] text-clox-faint">
                {t('fleetPlus.suggestions.hint', {
                  defaultValue: 'Tap a suggestion to assign that vehicle.',
                })}
              </p>
            </div>
          ) : null}

          <Select
            className="mb-3"
            label={t('market.assignVehicle')}
            required
            error={form.formState.errors.vehicleId?.message}
            value={vehicleIdWatch}
            {...form.register('vehicleId')}
          >
            <option value="">{t('market.selectVehicle')}</option>
            {activeVehicles.map((v) => {
              const classOk = isVehicleAdequateForJob(
                v.vehicleClass,
                selectedJob.minVehicleClass,
                selectedJob.chargeableWeightKg,
                dynamicRanks,
                dynamicMaxChargeable,
              );
              const dgOk = !selectedJob.requiresDg || Boolean(v.hasDg && v.dgDocumentId);
              const trailerOk =
                !selectedJob.requiredTrailerBodyType ||
                v.trailerBodyType === selectedJob.requiredTrailerBodyType;
              const mezzOk = !selectedJob.requiresMezzanineFloor || Boolean(v.hasMezzanineFloor);
              const busy = v.bidAvailable === false;
              const disabled = !classOk || !dgOk || !trailerOk || !mezzOk || busy;
              const complianceState = v.compliance?.aggregate?.state;
              const compliancePending =
                complianceState != null &&
                complianceState !== 'OK' &&
                complianceState !== 'EXPIRING';
              const busyHint = busy
                ? compliancePending
                  ? t('market.busyCompliancePending', { defaultValue: 'RWC / COI pending' })
                  : v.activityStatus === 'BID_COMMITTED'
                    ? t('market.busyOpenBid')
                    : v.activityStatus === 'PENDING_ASSIGNMENT'
                      ? t('market.busyPendingAssign')
                      : v.activityStatus === 'ON_TRIP'
                        ? t('market.busyOnTrip')
                        : t('market.notAvailable', { defaultValue: 'Not available' })
                : '';
              return (
                <option key={v.id} value={v.id} disabled={disabled}>
                  {carrierVehicleSelectLabel(v, t('dash'))}
                  {v.trailerBodyType ? ` · ${formatTrailerBodyLabel(v.trailerBodyType)}` : ''}
                  {v.hasMezzanineFloor ? ' · Mezz Decks' : ''}
                  {v.hasDg ? ' · DG' : ''}
                  {!classOk ? ` · ${t('market.notEligible')}` : ''}
                  {!dgOk
                    ? ` · ${t('market.notDgLicensed', { defaultValue: 'Not DG licensed' })}`
                    : ''}
                  {!trailerOk
                    ? ` · ${formatTrailerRequirementBadge(selectedJob.requiredTrailerBodyType)}`
                    : ''}
                  {!mezzOk ? ' · Mezzanine required' : ''}
                  {busy ? ` · ${busyHint}` : ''}
                </option>
              );
            })}
          </Select>

          {selectedJob.requiresDg && selectedVehicle?.dgDocumentId ? (
            <div className="mb-3 rounded-clox-sm border border-clox-border bg-clox-surface-alt p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-clox-orange" />
                  <span
                    className="truncate font-medium text-[var(--status-ok)]"
                    title={selectedVehicle.dgDocumentFilename || undefined}
                  >
                    ✓{' '}
                    {t('market.autoAttachedVehicleDgDoc', {
                      defaultValue: 'Vehicle DG Document:',
                    })}{' '}
                    {selectedVehicle.dgDocumentFilename || 'DG Licence'}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0 px-2 py-0.5 text-xs font-semibold"
                  onClick={() =>
                    void openDocumentContent(selectedVehicle.dgDocumentId!).catch((err) =>
                      toast.error(getErrorDetail(err)),
                    )
                  }
                >
                  {t('market.viewDoc', { defaultValue: 'View' })}
                </Button>
              </div>
            </div>
          ) : null}

          <Select
            className="mb-3"
            label={t('market.assignDriver')}
            required
            hint={
              suggestedDriverId
                ? t('market.driverSuggestedHint', {
                    defaultValue:
                      'Suggested drivers match licence class for the selected vehicle, schedule, and availability.',
                  })
                : undefined
            }
            error={form.formState.errors.driverId?.message}
            value={driverIdWatch}
            {...form.register('driverId')}
          >
            <option value="">{t('market.selectDriver')}</option>
            {sortDriversForJobDistance(activeDrivers, selectedJob?.routeDistanceKm).map((d) => {
              const assessment = assessDriverForBid(d, selectedVehicle?.vehicleClass);
              const disabled = !assessment.ok;
              const suggested = d.id === suggestedDriverId;
              return (
                <option key={d.id} value={d.id} disabled={disabled}>
                  {carrierDriverSelectLabel(d)}
                  {d.licenceClass ? ` · ${d.licenceClass}` : ''}
                  {` · ${driverScopeShortLabel(t, d.operatingScope)}`}
                  {suggested && !disabled
                    ? ` · ${t('market.suggested', { defaultValue: 'Suggested' })}`
                    : ''}
                  {disabled ? ` · ${assessment.reason}` : ''}
                </option>
              );
            })}
          </Select>

          {(() => {
            const chosen = activeDrivers.find((d) => d.id === driverIdWatch);
            return isLocalDriverOnLongHaulJob(
              chosen?.operatingScope,
              selectedJob?.routeDistanceKm,
            ) ? (
              <Notice tone="warn" className="mb-3">
                {t('drivers.localOnLongHaulWarning', {
                  km: Math.round(selectedJob?.routeDistanceKm ?? 0),
                  defaultValue:
                    'This driver is set to Local (≤100 km), while this job is ~{{km}} km. You can still assign them, and long-haul (>100 km) work & rest log rules will apply automatically.',
                })}
              </Notice>
            ) : null;
          })()}

          {selectedJob.isShortlisted && selectedJob.siteInductionUrl ? (
            <div className="mb-3 rounded-clox-sm border border-clox-border bg-clox-surface p-3 space-y-2">
              <label className="flex cursor-pointer items-start gap-2 text-xs text-clox-ink">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-clox-orange"
                  checked={driverInducted}
                  onChange={(e) => setDriverInducted(e.target.checked)}
                />
                <span>
                  <span className="font-semibold">
                    {t('jobs.induction.bidCheckboxLabel', {
                      defaultValue: "Selected driver has completed this site's induction",
                    })}
                  </span>
                  <span className="mt-0.5 block text-clox-mute">
                    {t('jobs.induction.bidCheckboxHint', {
                      defaultValue:
                        'Inducted drivers are recommended first to the sender. Non-inducted bids are still shown.',
                    })}
                  </span>
                </span>
              </label>
              {driverInducted ? (
                <Field
                  className="mb-0"
                  label={t('jobs.induction.refLabel', {
                    defaultValue: 'Induction card / reference # (optional)',
                  })}
                  placeholder="e.g. SI-88421"
                  maxLength={120}
                  value={inductionReference}
                  onChange={(e) => setInductionReference(e.target.value)}
                />
              ) : null}
            </div>
          ) : null}

          {driverIdWatch && !selectedDriverAssessment.ok ? (
            <Notice tone="warn" className="mb-3">
              {selectedDriverAssessment.reason ||
                t('market.driverUnavailableScheduled', {
                  defaultValue: 'This driver cannot be assigned for this bid.',
                })}
            </Notice>
          ) : null}
          {driverIdWatch &&
          selectedDriverAssessment.ok &&
          driverEligibilityMap.get(driverIdWatch)?.pendingLeaveWarning ? (
            <Notice tone="warn" className="mb-3">
              {driverEligibilityMap.get(driverIdWatch)?.pendingLeaveWarning?.message}
            </Notice>
          ) : null}

          {vehicleIdWatch && selectedVehicle?.bidAvailable === false ? (
            <Notice tone="warn" className="mb-3">
              {t('market.errorVehicleBusy')}
            </Notice>
          ) : null}
          {vehicleIdWatch &&
          selectedVehicle?.bidAvailable !== false &&
          !selectedVehicleDgOk ? (
            <Notice tone="warn" className="mb-3">
              <p>
                {t('market.errorVehicleNotDg', {
                  defaultValue:
                    'This job requires a Dangerous Goods (DG) licensed vehicle with a DG document uploaded.',
                })}
              </p>
              <p className="mt-1 text-xs">
                {t('market.errorVehicleNotDgHint', {
                  defaultValue:
                    'Choose a DG-licensed truck from the list, or open Fleet Management → upload a vehicle DG licence, then retry.',
                })}{' '}
                <Link to="/carrier/fleet" className="font-semibold text-clox-orange underline">
                  {t('nav.menuFleet', { defaultValue: 'Fleet Management' })}
                </Link>
              </p>
            </Notice>
          ) : null}
          {((vehicleIdWatch &&
            selectedVehicle?.bidAvailable !== false &&
            selectedVehicleDgOk &&
            (!selectedVehicleTrailerOk || !selectedVehicleMezzOk)) ||
            (jobHasTrailerEquipmentReq && !fleetHasMatchingEquipmentVehicle)) ? (
            <Notice tone="warn" className="mb-3">
              <p>
                {selectedJob.requiredTrailerBodyType && selectedJob.requiresMezzanineFloor
                  ? t('market.errorVehicleTrailerAndMezz', {
                      trailer:
                        formatTrailerBodyLabel(selectedJob.requiredTrailerBodyType) ??
                        selectedJob.requiredTrailerBodyType,
                      defaultValue: `This job requires a ${formatTrailerBodyLabel(selectedJob.requiredTrailerBodyType) ?? selectedJob.requiredTrailerBodyType} trailer with Mezzanine Floor (Mezz Decks).`,
                    })
                  : selectedJob.requiredTrailerBodyType
                    ? t('market.errorVehicleTrailerMismatch', {
                        trailer:
                          formatTrailerBodyLabel(selectedJob.requiredTrailerBodyType) ??
                          selectedJob.requiredTrailerBodyType,
                        defaultValue: `This job requires a ${formatTrailerBodyLabel(selectedJob.requiredTrailerBodyType) ?? selectedJob.requiredTrailerBodyType} trailer.`,
                      })
                    : t('market.errorVehicleMezzRequired', {
                        defaultValue:
                          'This job requires a truck registered with Mezzanine Floor (Mezz Decks).',
                      })}
              </p>
              <p className="mt-1 text-xs">
                {t('market.errorVehicleEquipmentHint', {
                  defaultValue:
                    'Select a matching truck or quickly update your trailer equipment in Fleet:',
                })}{' '}
                <Link to="/carrier/fleet" className="font-semibold text-clox-orange underline">
                  {t('market.addEquipmentInFleetLink', {
                    defaultValue: 'Add equipment to your fleet →',
                  })}
                </Link>
              </p>
            </Notice>
          ) : null}
          {vehicleIdWatch &&
          selectedVehicle?.bidAvailable !== false &&
          selectedVehicleDgOk &&
          selectedVehicleTrailerOk &&
          selectedVehicleMezzOk &&
          !vehicleEligible ? (
            <Notice tone="warn" className="mb-3">
              {t('market.errorVehicleUndersize')}
            </Notice>
          ) : null}
          {selectableVehicles.length === 0 ||
          (driverEligibilityMap.size === 0 && selectableDrivers.length === 0) ? (
            <Notice tone="info" className="mb-3">
              {t('market.noFleetAvailable')}
            </Notice>
          ) : null}
          {vehicleIdWatch &&
          activeDrivers.length > 0 &&
          !suggestedDriverId &&
          !driverBidCheckQuery.isLoading ? (
            <Notice tone="warn" className="mb-3">
              {t('market.noSuitableDriver', {
                defaultValue:
                  'No active driver matches this vehicle’s licence class, schedule, and availability. Pick another vehicle or update driver licences.',
              })}
            </Notice>
          ) : null}

          {isFixedFareRescue && fixedRescuePayoutCents != null && fixedRescuePayoutCents > 0 ? (
            <Notice tone="warn" className="mb-3">
              <p className="text-sm font-semibold text-clox-ink">
                {t('market.fixedRescueTitle', {
                  defaultValue: `Urgent Rescue Load — Guaranteed payout: {{amount}} ${taxSuffix}`,
                  amount: formatDollars(fixedRescuePayoutCents),
                })}
              </p>
              <p className="mt-1 text-xs text-clox-mute">
                {rescueCarrierBonusPercent > 0
                  ? t('market.fixedRescueBodyWithBonus', {
                      defaultValue:
                        'Includes +{{bonus}}% rescue bonus from CLOX share on the held fare. Select your vehicle, driver, and fastest ETA to claim.',
                      bonus: rescueCarrierBonusPercent,
                    })
                  : t('market.fixedRescueBody', {
                      defaultValue:
                        'Fixed payout on the sender’s held fare. Select your vehicle, driver, and fastest ETA to claim.',
                    })}
              </p>
            </Notice>
          ) : minBidNetCents != null && minBidNetCents > 0 ? (
            <Notice tone="info" className="mb-3">
              <p className="text-sm font-medium text-clox-ink">
                {t('market.minPayoutNotice', {
                  defaultValue: 'Minimum payout (hard floor): {{amount}} {{taxLabel}} — bids cannot go below this.',
                  amount: formatDollars(minBidNetCents),
                  taxLabel: taxSuffix,
                })}
              </p>
              <p className="mt-1 text-xs text-clox-mute">
                {isCarrierGstRegistered
                  ? t('market.minPayoutReasonLine', {
                      defaultValue: 'Based on {{vehicleClass}} rate floor{{metric}}{{dg}} ({{exGst}} ex GST).',
                      vehicleClass:
                        bidMinQuery.data?.floorVehicleClass ??
                        selectedJob.minVehicleClass ??
                        selectedVehicle?.vehicleClass ??
                        'required class',
                      metric:
                        selectedJob.pricingModel === 'PER_KM' &&
                        selectedJob.routeDistanceKm != null &&
                        selectedJob.routeDistanceKm > 0
                          ? ` · ${selectedJob.routeDistanceKm} km`
                          : selectedJob.pricingModel === 'HOURLY' &&
                              selectedJob.billableHours != null &&
                              selectedJob.billableHours > 0
                            ? ` · ${selectedJob.billableHours} billable hrs`
                            : '',
                      dg: selectedJob.requiresDg ? ' · DG load' : '',
                      exGst: formatDollars(Math.round(minBidNetCents / 1.1)),
                    })
                  : t('market.minPayoutReasonLineNoGst', {
                      defaultValue: 'Based on {{vehicleClass}} rate floor{{metric}}{{dg}} (no GST — ABN not GST-registered).',
                      vehicleClass:
                        bidMinQuery.data?.floorVehicleClass ??
                        selectedJob.minVehicleClass ??
                        selectedVehicle?.vehicleClass ??
                        'required class',
                      metric:
                        selectedJob.pricingModel === 'PER_KM' &&
                        selectedJob.routeDistanceKm != null &&
                        selectedJob.routeDistanceKm > 0
                          ? ` · ${selectedJob.routeDistanceKm} km`
                          : selectedJob.pricingModel === 'HOURLY' &&
                              selectedJob.billableHours != null &&
                              selectedJob.billableHours > 0
                            ? ` · ${selectedJob.billableHours} billable hrs`
                            : '',
                      dg: selectedJob.requiresDg ? ' · DG load' : '',
                    })}
              </p>
              {selectedJob.estimateNetToCarrierCents != null &&
              selectedJob.estimateNetToCarrierCents > minBidNetCents ? (
                <p className="mt-1 text-xs text-clox-mute">
                  {t('market.estMarketPayoutGuideLine', {
                    defaultValue: `Est. market payout: {{amount}} ${taxSuffix} — you may bid competitively down to the hard floor.`,
                    amount: formatDollars(selectedJob.estimateNetToCarrierCents),
                  })}
                </p>
              ) : null}
              {bidMinQuery.isFetching ? (
                <p className="mt-1 text-xs text-clox-mute">
                  {t('market.minPayoutUpdating', {
                    defaultValue: 'Updating minimum for selected vehicle…',
                  })}
                </p>
              ) : null}
            </Notice>
          ) : null}
          {bidMinQuery.data?.selectedVehicleFloorNetToCarrierCents != null &&
          bidMinQuery.data.selectedVehicleFloorNetToCarrierCents > (minBidNetCents ?? 0) &&
          Number.isFinite(amountWatch) &&
          Math.round(Number(amountWatch) * 100) >= (minBidNetCents ?? 0) &&
          Math.round(Number(amountWatch) * 100) <
            bidMinQuery.data.selectedVehicleFloorNetToCarrierCents ? (
            <Notice tone="warn" className="mb-3">
              {t('market.largerVehicleFloorAdvisory', {
                defaultValue: `Advisory: Your bid is below the typical cost-recovery floor for a {{selectedClass}} ({{amount}} ${taxSuffix}), though allowed for this {{jobClass}} job.`,
                selectedClass: bidMinQuery.data.vehicleClass,
                jobClass: bidMinQuery.data.floorVehicleClass ?? selectedJob.minVehicleClass ?? 'required',
                amount: formatDollars(bidMinQuery.data.selectedVehicleFloorNetToCarrierCents),
              })}
            </Notice>
          ) : null}
          <Field
            type="number"
            step="0.01"
            min={minBidAud ?? undefined}
            readOnly={isFixedFareRescue}
            label={
              isFixedFareRescue
                ? t('validation.carrierRescuePayoutAudLabel', {
                    defaultValue: 'Guaranteed rescue payout (AUD)',
                  })
                : t('validation.carrierPayoutAudLabel', {
                    defaultValue: 'Your payout (AUD)',
                  })
            }
            hint={
              isFixedFareRescue
                ? t('market.fixedRescueFieldHint', {
                    defaultValue: `Fixed payout (${taxSuffix}) — locked to the held fare.`,
                  })
                : minBidAud != null
                  ? t('market.minBidFieldHint', {
                      defaultValue: 'Minimum payout {{amount}} {{taxLabel}}',
                      amount: formatDollars(minBidNetCents ?? 0),
                      taxLabel: taxSuffix,
                    })
                  : t('market.payoutFieldHint', {
                      defaultValue: 'Enter what you want to receive for this job ({{taxLabel}}).',
                      taxLabel: taxSuffix,
                    })
            }
            required
            error={form.formState.errors.amountAud?.message}
            {...form.register('amountAud', { valueAsNumber: true })}
          />
          {Number.isFinite(amountWatch) && Number(amountWatch) > 0 ? (
            <div className="mb-3 rounded-clox-sm border border-clox-border bg-clox-surface-alt px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-clox-mute">
                  {t('market.livePayoutPreviewLabel', { defaultValue: 'Your take-home' })}
                </span>
                <span className="font-mono font-semibold text-clox-ink">
                  {isCarrierGstRegistered ? (
                    <>
                      {formatDollars(Math.round((Number(amountWatch) * 100) / 1.1))} ex GST (
                      {formatDollars(Math.round(Number(amountWatch) * 100))} inc GST)
                    </>
                  ) : (
                    <>{formatDollars(Math.round(Number(amountWatch) * 100))} (no GST)</>
                  )}
                </span>
              </div>
              {selectedJob.pricingModel === 'PER_KM' &&
              selectedJob.routeDistanceKm != null &&
              selectedJob.routeDistanceKm > 0 ? (
                <div className="mt-1 flex items-center justify-between text-clox-mute">
                  <span>{t('market.liveUnitRateLabel', { defaultValue: 'Effective rate' })}</span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {isCarrierGstRegistered ? (
                      <>
                        ${(Number(amountWatch) / selectedJob.routeDistanceKm).toFixed(2)}/km inc GST · $
                        {(Number(amountWatch) / 1.1 / selectedJob.routeDistanceKm).toFixed(2)}/km ex GST
                      </>
                    ) : (
                      <>${(Number(amountWatch) / selectedJob.routeDistanceKm).toFixed(2)}/km (no GST)</>
                    )}
                  </span>
                </div>
              ) : selectedJob.pricingModel === 'HOURLY' &&
                selectedJob.billableHours != null &&
                selectedJob.billableHours > 0 ? (
                <div className="mt-1 flex items-center justify-between text-clox-mute">
                  <span>{t('market.liveUnitRateLabel', { defaultValue: 'Effective rate' })}</span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {isCarrierGstRegistered ? (
                      <>
                        ${(Number(amountWatch) / selectedJob.billableHours).toFixed(2)}/hr inc GST · $
                        {(Number(amountWatch) / 1.1 / selectedJob.billableHours).toFixed(2)}/hr ex GST
                      </>
                    ) : (
                      <>${(Number(amountWatch) / selectedJob.billableHours).toFixed(2)}/hr (no GST)</>
                    )}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
          {!isFixedFareRescue &&
          selectedJob.estimateNetToCarrierCents != null &&
          selectedJob.estimateNetToCarrierCents > 0 &&
          Number.isFinite(amountWatch) &&
          Math.round(Number(amountWatch) * 100) >
            Math.round(selectedJob.estimateNetToCarrierCents * OUTLIER_BID_MULTIPLIER) ? (
            <Notice tone="warn" className="mb-3">
              {t('market.outlierBidWarning', {
                defaultValue: `Heads up: Your bid is more than ${OUTLIER_BID_MULTIPLIER}× the typical market payout ({{est}} ${taxSuffix}) — please double-check for typos.`,
                est: formatDollars(selectedJob.estimateNetToCarrierCents),
              })}
            </Notice>
          ) : null}
          <Field
            type="number"
            label={t('validation.etaMinutesLabel')}
            required
            error={form.formState.errors.etaMinutes?.message}
            {...form.register('etaMinutes', { valueAsNumber: true })}
          />
          <Button
            type="submit"
            variant="cta"
            size="block"
            disabled={
              bid.isPending ||
              !hasFleet ||
              !vehicleEligible ||
              !driverEligible ||
              selectableVehicles.length === 0 ||
              (driverEligibilityMap.size === 0 && selectableDrivers.length === 0) ||
              (minBidAud != null &&
                Number.isFinite(amountWatch) &&
                Number(amountWatch) + 1e-9 < minBidAud)
            }
          >
            {bid.isPending ? t('submitting') : t('market.submitProposal')}
          </Button>
                        </form>
                      </div>
                    ) : null}
                    </div>
                  );
                }}
              />
              <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
            </>
          )}
        </>
      )}

    </div>
  );
}
