import type { SiteInductionMode, SiteInductionStatus } from '@/lib/site-induction';
import { http } from '@/lib/http';

export type JobEditMode = 'FULL' | 'RECEIVER' | 'NONE';

export type SenderFeeDisclosure = {
  feePercent: number;
  mode: 'EXCLUSIVE' | 'INCLUSIVE';
  feeIncGstCents: number;
  chargeIncGstCents: number;
};

export type JobSummary = {
  id: string;
  refCode?: string | null;
  status: string;
  matchStatus?: 'READY' | 'NEAR_MATCH';
  nearMatchReason?: string | null;
  pricingModel: string;
  title: string | null;
  poReference?: string | null;
  receiverName?: string | null;
  receiverEmail?: string | null;
  receiverPhone?: string | null;
  receiverAltEmail?: string | null;
  receiverAltPhone?: string | null;
  deadWeightKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  loadTypes?: string[];
  loadTypeSubtypes?: string[];
  hourlyPattern?: string | null;
  minVehicleClass: string | null;
  recommendedVehicleClass: string | null;
  pricingVehicleClass?: string | null;
  chargeableWeightKg: number | null;
  siteManeuverability?: string | null;
  siteFacility?: string | null;
  hasSiteInduction?: boolean;
  requiresSiteInduction?: boolean;
  siteInductionUrl?: string | null;
  siteInductionNotes?: string | null;
  siteInductionMode?: SiteInductionMode;
  siteInductionDeadlineHours?: number;
  siteDisclaimerAcceptedAt?: string | null;
  requiresDg: boolean;
  requiresReefer?: boolean;
  requiredTrailerBodyType?: 'TAUTLINER' | 'PANTECH' | 'DROP_DECK' | 'FLATBED' | 'REEFER' | 'CONTAINER' | null;
  requiresMezzanineFloor?: boolean;
  isBackhaul?: boolean;
  dgDocumentId?: string | null;
  dgDocumentFilename?: string | null;
  createdAt?: string;
  publishedAt?: string | null;
  /** Set when sender asked to go live but Ops/invoice still blocking. */
  publishRequestedAt?: string | null;
  pickupAt?: string | null;
  dropoffWindowStart?: string | null;
  dropoffWindowEnd?: string | null;
  /** Trip completion time when the job finished. */
  completedAt?: string | null;
  route: {
    distanceKm: number | null;
    durationMinutes: number | null;
    fatigueBreakMinutes: number;
    billableHours: number | null;
    mock: boolean;
  };
  estimate: {
    exGstCents: number | null;
    gstCents: number | null;
    incGstCents: number | null;
  };
  /** Sender-facing hard floor snapshot (Wave 1+). */
  rateFloor?: {
    versionId: string | null;
    exGstCents: number | null;
    incGstCents: number | null;
    breakdown?: Record<string, unknown> | null;
  } | null;
  /** Active platform service fee disclosure for this sender (from PlatformSettings / override). */
  senderFee?: SenderFeeDisclosure | null;
  openProposalCount?: number;
  editability?: { mode: JobEditMode; reason: string };
  /** Present on sender list + detail — used for Pending payment vs Paid & locked chips. */
  assignment?: {
    id: string;
    status: string;
    lockedAt: string | null;
    paidAndConfirmed: boolean;
    driverInductionConfirmedAt?: string | null;
    driverInductionReference?: string | null;
    driverInductionPreviouslyCompleted?: boolean;
    inductionDeadlineAt?: string | null;
    inductionStatus?: SiteInductionStatus | null;
    stopInductions?: Array<{
      jobStopId: string;
      confirmedAt: string | null;
      reference: string | null;
      previouslyCompleted: boolean;
    }>;
  } | null;
  trip?: { id: string; status: string; completedAt?: string | null } | null;
  proposals?: Array<{
    id: string;
    status: string;
    amountIncGstCents: number;
    etaMinutes: number | null;
    carrierLabel: string;
    carrierCompanyId?: string;
    carrierCompanyIdMasked?: boolean;
    /** Present when identity is masked (pre-completion). */
    reliabilityScore?: number | null;
    carrierCompany?: {
      id: string;
      legalName: string;
      tradingName?: string | null;
      email?: string | null;
      phone?: string | null;
      abn?: string | null;
      reliabilityScore?: number | null;
    } | null;
    vehicleClass: string | null;
    vehicleLabel?: string | null;
    vehicleRegistration?: string | null;
    driver?: {
      id: string;
      name?: string | null;
      email?: string | null;
      phone?: string | null;
      licenceClass?: string | null;
    } | null;
    dgDocumentId?: string | null;
    dgDocumentFilename?: string | null;
    dgVerified?: boolean;
    driverInducted?: boolean;
    inductionReference?: string | null;
    shortlistedAt?: string | null;
    /** Omitted on sender job detail (split math hidden). */
    netToCarrierCents?: number;
  }>;
  payment?: {
    id: string;
    status: string;
    amountIncGstCents: number;
    stripePaymentIntentId: string | null;
    type?: string;
  } | null;
  openException?: {
    id: string;
    kind: string;
    phase: string;
    status: string;
    note: string | null;
    openedAt: string;
    escalatedAt: string | null;
    proposedVehicleId?: string | null;
    proposedDriverId?: string | null;
    proposedAt?: string | null;
    proposedVehicle?: {
      id: string;
      registration: string | null;
      label: string | null;
      vehicleClass: string | null;
    } | null;
    proposedDriver?: { id: string; email: string | null; name: string | null } | null;
  } | null;
  loadProfile?: {
    peakOnboardKg: number;
    totalPickupKg: number;
    segments: Array<{
      sequence: number;
      stopType: string;
      weightKg: number | null;
      onboardKgAfter: number;
    }>;
  } | null;
  stops: Array<{
    id?: string;
    sequence: number;
    stopType: string;
    label?: string | null;
    addressLine?: string | null;
    suburb: string | null;
    state: string | null;
    postcode?: string | null;
    lat?: number | null;
    lng?: number | null;
    receiverName?: string | null;
    receiverEmail?: string | null;
    pickupContactName?: string | null;
    pickupContactEmail?: string | null;
    pickupContactPhone?: string | null;
    weightKg?: number | null;
    siteInductionUrl?: string | null;
    siteInductionNotes?: string | null;
  }>;
};

export type SenderFeeBreakdown = {
  mode: 'EXCLUSIVE' | 'INCLUSIVE';
  feePercent: number;
  baseIncGstCents: number;
  feeIncGstCents: number;
  chargeIncGstCents: number;
};

export type AcceptProposalResult = {
  paymentEventId: string;
  paymentStatus: string;
  amountIncGstCents: number;
  stripePaymentIntentId: string | null;
  jobId: string | null;
  assignmentId: string | null;
  assignmentStatus: string | null;
  lockedAt: string | null;
  paidAndConfirmed: boolean;
  idempotentReplay: boolean;
  clientSecret?: string | null;
  customerSessionClientSecret?: string | null;
  publishableKey?: string | null;
  stripeStatus?: string;
  mock?: boolean;
  message?: string;
  senderFee?: SenderFeeBreakdown;
};

export type ProposalChargePreview = {
  proposalId: string;
  jobId: string;
  baseIncGstCents: number;
  feeIncGstCents: number;
  chargeIncGstCents: number;
  feePercent: number;
  mode: 'EXCLUSIVE' | 'INCLUSIVE';
  senderFeeOverrideId: string | null;
  /** Effective platform GST % applied to this charge (0 when platform is not GST-registered). */
  gstPercent?: number;
  chargeExGstCents?: number;
  chargeGstCents?: number;
  /** True on marketplace rescue re-accept when the sender's prior captured fare is reused (no new card charge). */
  reusesPriorCharge?: boolean;
  priorChargeIncGstCents?: number | null;
};

export type CarrierAssignment = {
  id: string;
  status: string;
  lockedAt: string | null;
  paidAndConfirmed: boolean;
  tripBlockedUntilPaid: boolean;
  canReassign: boolean;
  /** Present when a trip exception blocks direct reassign (use Exceptions → sender approve). */
  openTripExceptionId?: string | null;
  openTripExceptionStatus?: string | null;
  openTripExceptionKind?: string | null;
  amountIncGstCents: number;
  /** Expected carrier net from accepted bid. */
  netToCarrierCents?: number;
  carrierPercent?: number;
  etaMinutes: number | null;
  induction?: {
    url: string | null;
    notes: string | null;
    mode: SiteInductionMode;
    deadlineAt: string | null;
    status: SiteInductionStatus | null;
    confirmedAt: string | null;
    reference: string | null;
    previouslyCompleted: boolean;
  } | null;
  job: {
    id: string;
    title: string | null;
    status: string;
    pricingModel: string;
    estimateIncGstCents: number | null;
    minVehicleClass: string | null;
  };
  vehicle: {
    id: string;
    registration: string | null;
    vehicleClass: string | null;
    status: string;
  } | null;
  driver: {
    id: string;
    status: string;
    user: { email: string; name: string | null };
  } | null;
  trip: { id: string; status: string } | null;
};

export type MarketBoardJob = {
  id: string;
  refCode?: string | null;
  title: string | null;
  status: string;
  matchStatus?: 'READY' | 'NEAR_MATCH';
  nearMatchReason?: string | null;
  pricingModel: string;
  minVehicleClass: string | null;
  requiresDg: boolean;
  dgDocumentId?: string | null;
  dgDocumentFilename?: string | null;
  requiresReefer: boolean;
  requiresOversize?: boolean;
  requiredTrailerBodyType?: 'TAUTLINER' | 'PANTECH' | 'DROP_DECK' | 'FLATBED' | 'REEFER' | 'CONTAINER' | null;
  requiresMezzanineFloor?: boolean;
  deadWeightKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  chargeableWeightKg?: number | null;
  estimateIncGstCents: number | null;
  /** Guide net from sender estimate (pre-bid). */
  estimateNetToCarrierCents: number | null;
  /** Submitted bid gross when alreadyBid. */
  myBidIncGstCents?: number | null;
  /** Net from submitted bid when alreadyBid. */
  myNetToCarrierCents?: number | null;
  /** Prefer bid net when present; else estimate net. */
  displayNetToCarrierCents?: number | null;
  routeDistanceKm: number | null;
  routeDurationMinutes?: number | null;
  routeFatigueBreakMinutes: number;
  billableHours: number | null;
  marketplacePriority?: boolean;
  rescueDiscountPercent?: number | null;
  rescueCarrierBonusPercent?: number | null;
  isFixedFareRescue?: boolean;
  fixedRescuePayoutCents?: number | null;
  /** Gross settlement floor (internal). Prefer minBidNetToCarrierCents in carrier UI. */
  minBidIncGstCents?: number | null;
  /** Carrier-facing minimum payout (net inc GST). */
  minBidNetToCarrierCents?: number | null;
  rateFloorVersionId?: string | null;
  rateFloorVersionLabel?: string | null;
  siteManeuverability?: string | null;
  siteFacility?: string | null;
  hasSiteInduction?: boolean;
  siteInductionMode?: SiteInductionMode;
  isShortlisted?: boolean;
  siteInductionUrl?: string | null;
  siteInductionNotes?: string | null;
  pickupAt: string | null;
  dropoffWindowStart?: string | null;
  dropoffWindowEnd?: string | null;
  publishedAt: string | null;
  alreadyBid: boolean;
  loadProfile?: {
    peakOnboardKg: number;
    totalPickupKg: number;
    segments: Array<{
      sequence: number;
      stopType: string;
      weightKg: number | null;
      onboardKgAfter: number;
    }>;
  } | null;
  stops?: Array<{
    sequence: number;
    stopType: string;
    addressLine?: string | null;
    suburb?: string | null;
    state?: string | null;
    postcode?: string | null;
    weightKg?: number | null;
  }>;
  stopsSummary: string;
};

export type MarketBoard = {
  netPayoutHint: string;
  /** Effective platform GST % (0 when platform is not GST-registered). */
  gstPercent?: number;
  /** Effective carrier % for this company (national ± uplift). */
  carrierPercent?: number;
  nationalCarrierPercent?: number;
  /** True when carrier ABN is GST-registered (RCTI); false = Payment Statement (no GST). */
  carrierGstRegistered?: boolean;
  carrierReliabilityScore?: number;
  carrierReliabilityTier?: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'CRITICAL';
  jobs: MarketBoardJob[];
};

export function listSenderJobs() {
  return http.get<JobSummary[]>('/jobs').then((r) => r.data);
}

export function getSenderJob(id: string) {
  return http.get<JobSummary>(`/jobs/${id}`).then((r) => r.data);
}

export type SenderSiteInductionItem = {
  id: string;
  companyId: string;
  siteKey: string;
  siteLabel: string;
  inductionUrl: string;
  inductionNotes: string | null;
  defaultMode: SiteInductionMode;
  defaultDeadlineHours: number;
  updatedAt: string;
};

export function listSenderSiteInductions() {
  return http
    .get<{ items: SenderSiteInductionItem[] }>('/jobs/site-inductions')
    .then((r) => r.data);
}

export function updateJobSiteInduction(
  jobId: string,
  payload: {
    siteInductionUrl?: string | null;
    siteInductionNotes?: string | null;
    stopInductions?: Array<{
      stopId: string;
      siteInductionUrl?: string | null;
      siteInductionNotes?: string | null;
    }>;
  },
) {
  return http
    .patch<JobSummary>(`/jobs/${jobId}/site-induction`, payload)
    .then((r) => r.data);
}

export function shortlistProposal(jobId: string, proposalId: string) {
  return http
    .post<{ id: string; shortlistedAt: string }>(`/jobs/${jobId}/proposals/${proposalId}/shortlist`)
    .then((r) => r.data);
}

export function createJob(payload: Record<string, unknown>) {
  return http.post<JobSummary>('/jobs', payload).then((r) => r.data);
}

export function updateJob(id: string, payload: Record<string, unknown>) {
  return http.patch<JobSummary>(`/jobs/${id}`, payload).then((r) => r.data);
}

export function updateJobReceiver(
  id: string,
  payload: {
    receiverName: string;
    receiverEmail: string;
    receiverPhone?: string | null;
    receiverAltEmail?: string | null;
    receiverAltPhone?: string | null;
    stops?: Array<{
      id: string;
      receiverName?: string | null;
      receiverEmail?: string | null;
      pickupContactName?: string | null;
      pickupContactEmail?: string | null;
      pickupContactPhone?: string | null;
    }>;
  },
) {
  return http.patch<JobSummary>(`/jobs/${id}/receiver`, payload).then((r) => r.data);
}

export function publishJob(id: string) {
  return http.post<JobSummary>(`/jobs/${id}/publish`, {}).then((r) => r.data);
}

export type RequestPublishResult = {
  status: 'READY' | 'BLOCKED';
  next: 'publish' | 'onboarding' | 'waiting_ops';
  href: string | null;
  goNoGo: {
    opsApproved: boolean;
    invoiceComplete: boolean;
    paymentReady: boolean;
    accountActive: boolean;
    canDraft: boolean;
    canPublishLive: boolean;
    canBook: boolean;
  };
  blockers?: string[];
  job: JobSummary;
};

/** Publishes when eligible; otherwise stamps publishRequestedAt and returns onboarding next. */
export function requestPublishJob(id: string) {
  return http
    .post<RequestPublishResult>(`/jobs/${id}/request-publish`, {})
    .then((r) => r.data);
}

export function cancelJob(id: string) {
  return http.post<{ id: string; status: string }>(`/jobs/${id}/cancel`, {}).then((r) => r.data);
}

export function withdrawProposal(proposalId: string) {
  return http
    .post<{ id: string; jobId: string; status: string }>(`/matching/proposals/${proposalId}/withdraw`, {})
    .then((r) => r.data);
}

export function withdrawProposalByJobId(jobId: string) {
  return http
    .post<{ id: string; jobId: string; status: string }>(`/matching/jobs/${jobId}/withdraw`, {})
    .then((r) => r.data);
}

export function previewProposalCharge(jobId: string, proposalId: string) {
  return http
    .get<ProposalChargePreview>(`/jobs/${jobId}/proposals/${proposalId}/charge-preview`)
    .then((r) => r.data);
}

export function acceptProposal(jobId: string, proposalId: string) {
  return http
    .post<AcceptProposalResult>(
      `/jobs/${jobId}/proposals/${proposalId}/accept`,
      {},
      { timeout: 90_000 },
    )
    .then((r) => r.data);
}

/** After SCA / webhook lag — re-read PaymentIntent from Stripe and lock if succeeded. */
export function syncJobPayment(jobId: string) {
  return http
    .post<AcceptProposalResult>(`/payments/jobs/${jobId}/sync`, {}, { timeout: 90_000 })
    .then((r) => r.data);
}

export function getCarrierAssignments() {
  return http.get<CarrierAssignment[]>('/payments/assignments').then((r) => r.data);
}

export function getJobPayment(jobId: string) {
  return http.get(`/payments/jobs/${jobId}`).then((r) => r.data);
}

export function recommendVehicle(payload: {
  deadWeightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  peakOnboardKg?: number;
  loadTypes?: string[];
}) {
  return http
    .post<{
      chargeableWeightKg: number;
      peakOnboardKg?: number | null;
      classWeightKg?: number;
      recommendedVehicleClass: string;
    }>('/jobs/meta/recommend', payload)
    .then((r) => r.data);
}

export type JobRouteEstimate = {
  distanceKm: number;
  durationMinutes: number;
  drivingMinutes: number;
  fatigueBreakMinutes: number;
  billableHours: number | null;
  minBillableHours?: number | null;
  hourlyRateCents?: number | null;
  perKmRateCents?: number | null;
  minBaseCents?: number;
  minChargeIncGstCents?: number;
  estimateExGstCents?: number;
  estimateIncGstCents?: number;
  pricingVehicleClass?: string;
  estimateRange?: {
    minExGstCents?: number;
    maxExGstCents?: number;
    minIncGstCents: number;
    maxIncGstCents: number;
    maxClassCode: string | null;
  };
  rateFloorExGstCents?: number | null;
  rateFloorIncGstCents?: number | null;
  rateFloorVersionId?: string | null;
  senderFee?: SenderFeeDisclosure | null;
  recommendedPricingModel?: 'HOURLY' | 'PER_KM';
  recommendationReason?: 'MULTI_STOP' | 'METRO_UNDER_100KM' | 'REGIONAL_OVER_100KM';
  hasToll?: boolean | null;
  mock: boolean;
  routeSource?: 'valhalla' | 'mock';
  encodedPolyline?: string | null;
};

export type RateFloorPreview = {
  floorExGstCents: number;
  floorIncGstCents: number;
  versionId: string;
  versionLabel: string;
  currency: string;
  message: string;
  breakdown: Record<string, unknown>;
};

export type RateFloorPreviewInput = {
  vehicleClassCode: string;
  pricingModel: 'PER_KM' | 'HOURLY';
  distanceKm?: number | null;
  billableHours?: number | null;
  at?: string | null;
  pickupState?: string | null;
  bodyCode?: 'DRY' | 'TAILLIFT' | 'REEFER' | 'TIPPER' | 'CRANE' | 'TANKER' | 'DG' | 'LIVESTOCK' | 'MEZZANINE' | null;
  requiresReefer?: boolean | null;
  requiresDg?: boolean | null;
  requiresMezzanineFloor?: boolean | null;
  backhaul?: boolean | null;
};

/** `guest: true` uses the public rate-limited preview (compose before an account exists). */
export function previewRateFloor(
  payload: RateFloorPreviewInput,
  options?: { guest?: boolean },
) {
  const path = options?.guest ? '/jobs/public/pricing-floor' : '/jobs/pricing/floor';
  return http.post<RateFloorPreview>(path, payload).then((r) => r.data);
}

export function previewJobRoute(
  payload: {
    pricingModel: 'PER_KM' | 'HOURLY';
    stops: Array<Record<string, unknown>>;
    vehicleClass?: string;
    requiresDg?: boolean;
    pickupAt?: string | null;
    bodyCode?: string | null;
    requiresReefer?: boolean;
    requiresMezzanineFloor?: boolean;
    isBackhaul?: boolean;
    loadingMinutes?: number;
    unloadingMinutes?: number;
  },
  options?: { guest?: boolean },
) {
  const path = options?.guest ? '/jobs/public/route-estimate' : '/jobs/route-estimate';
  return http.post<JobRouteEstimate>(path, payload).then((r) => r.data);
}

export function getMarketBoard() {
  return http.get<MarketBoard>('/matching/board').then((r) => r.data);
}

export type BidMinimumPreview = {
  jobId: string;
  vehicleId: string;
  vehicleClass: string;
  /** Job's required vehicle class that anchors the enforced hard floor. */
  floorVehicleClass?: string;
  isFixedFareRescue?: boolean;
  rescueCarrierBonusPercent?: number;
  fixedRescuePayoutCents?: number | null;
  minBidIncGstCents: number;
  minBidNetToCarrierCents: number;
  rateFloorIncGstCents: number | null;
  rateFloorVersionId: string | null;
  /** Optional non-blocking cost-recovery floor for the carrier's larger truck class. */
  selectedVehicleFloorIncGstCents?: number | null;
  selectedVehicleFloorNetToCarrierCents?: number | null;
  carrierPercent: number;
  carrierGstRegistered?: boolean;
  feePercent: number;
  feeMode: string;
};

/** Same floors as bid submit for the selected vehicle class. */
export function previewBidMinimum(jobId: string, vehicleId: string) {
  return http
    .get<BidMinimumPreview>(`/matching/jobs/${jobId}/bid-minimum`, {
      params: { vehicleId },
    })
    .then((r) => r.data);
}

export function submitBid(payload: {
  jobId: string;
  vehicleId: string;
  driverId: string;
  amountIncGstCents: number;
  etaMinutes: number;
  dgDocumentId?: string | null;
  driverInducted?: boolean;
  inductionReference?: string | null;
}) {
  return http.post('/matching/bids', payload).then((r) => r.data);
}

export type VehicleClassItem = {
  id?: string;
  code: string;
  name?: string;
  rank: number;
  maxChargeableWeightKg: number;
  maxLengthCm: number;
  maxWidthCm: number;
  maxHeightCm: number;
  minLicenceClass: string;
  suggestedGvmKg?: number;
  suggestedTareKg?: number;
  isActive?: boolean;
  freeWaitPickupMinutes?: number | null;
  freeWaitDropMinutes?: number | null;
  waitingCentsPerMinuteIncGst?: number | null;
};

export type VehicleClassesMetaResponse = {
  classes: VehicleClassItem[];
  classCodes: string[];
  ranks: Record<string, number>;
  minLicences: Record<string, string>;
  maxChargeableKg: Record<string, number>;
  maxDimsCm: Record<string, { lengthCm: number; widthCm: number; heightCm: number }>;
  suggestedGvmKg: Record<string, number>;
  suggestedTareKg: Record<string, number>;
  chargeableFormula: string;
};

export function getVehicleClassesMeta() {
  return http.get<VehicleClassesMetaResponse>('/jobs/meta/vehicle-classes').then((r) => r.data);
}

export type RegionMetaItem = {
  id: string;
  code: string;
  name: string;
  enabled: boolean;
  territories: Array<{
    id: string;
    code: string;
    name: string;
    enabled: boolean;
  }>;
};

export type RegionsMetaResponse = {
  regions: RegionMetaItem[];
  enabledCodes: string[];
};

export function getRegionsMeta() {
  return http.get<RegionsMetaResponse>('/jobs/meta/regions').then((r) => r.data);
}

export type WaitPolicyMetaResponse = {
  freeWaitPickupMinutes: number;
  freeWaitDropMinutes: number;
  waitingCentsPerMinuteIncGst: number;
};

export function getWaitPolicyMeta() {
  return http.get<WaitPolicyMetaResponse>('/jobs/meta/wait-policy').then((r) => r.data);
}
