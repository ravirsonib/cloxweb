import type { TFunction } from 'i18next';
import { ApiError } from '@/lib/http/client';

export type CarrierGoNoGo = {
  profileComplete: boolean;
  connectReady: boolean;
  fleetReady: boolean;
  driversReady: boolean;
  capabilitiesSet: boolean;
  opsApproved: boolean;
  canBid: boolean;
  netPayoutHint?: string;
};

export type BidEligibilityErrorInfo = {
  isNotBidEligible: boolean;
  goNoGo: Partial<CarrierGoNoGo> | null;
};

export type FleetStatusSummary = {
  total: number;
  active: number;
  maintenance: number;
  suspended: number;
  pendingReview: number;
  retired: number;
  draft: number;
  other: number;
};

export type DriverStatusSummary = {
  total: number;
  active: number;
  suspended: number;
  disabled: number;
  pendingReview: number;
  invited: number;
  other: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Extract `CARRIER_NOT_BID_ELIGIBLE` + `goNoGo` from RFC 7807 `ApiError.data`. */
export function parseBidEligibilityError(error: unknown): BidEligibilityErrorInfo {
  if (!(error instanceof ApiError)) {
    return { isNotBidEligible: false, goNoGo: null };
  }
  const data = isRecord(error.data) ? error.data : null;
  const code = typeof data?.code === 'string' ? data.code : error.code;
  const isNotBidEligible =
    code === 'CARRIER_NOT_BID_ELIGIBLE' ||
    /cannot view job board until bid-eligible/i.test(error.detail);

  if (!isNotBidEligible) {
    return { isNotBidEligible: false, goNoGo: null };
  }

  const rawGoNoGo = data && isRecord(data.goNoGo) ? data.goNoGo : null;
  if (!rawGoNoGo) {
    return { isNotBidEligible: true, goNoGo: null };
  }

  const goNoGo: Partial<CarrierGoNoGo> = {};
  if (typeof rawGoNoGo.opsApproved === 'boolean') goNoGo.opsApproved = rawGoNoGo.opsApproved;
  if (typeof rawGoNoGo.connectReady === 'boolean') goNoGo.connectReady = rawGoNoGo.connectReady;
  if (typeof rawGoNoGo.fleetReady === 'boolean') goNoGo.fleetReady = rawGoNoGo.fleetReady;
  if (typeof rawGoNoGo.driversReady === 'boolean') goNoGo.driversReady = rawGoNoGo.driversReady;
  if (typeof rawGoNoGo.profileComplete === 'boolean') {
    goNoGo.profileComplete = rawGoNoGo.profileComplete;
  }
  if (typeof rawGoNoGo.capabilitiesSet === 'boolean') {
    goNoGo.capabilitiesSet = rawGoNoGo.capabilitiesSet;
  }
  if (typeof rawGoNoGo.canBid === 'boolean') goNoGo.canBid = rawGoNoGo.canBid;

  return { isNotBidEligible: true, goNoGo };
}

export function summarizeFleetStatuses(
  vehicles: ReadonlyArray<{ status: string }>,
): FleetStatusSummary {
  const summary: FleetStatusSummary = {
    total: vehicles.length,
    active: 0,
    maintenance: 0,
    suspended: 0,
    pendingReview: 0,
    retired: 0,
    draft: 0,
    other: 0,
  };
  for (const v of vehicles) {
    switch (v.status) {
      case 'ACTIVE':
        summary.active += 1;
        break;
      case 'MAINTENANCE':
        summary.maintenance += 1;
        break;
      case 'SUSPENDED':
        summary.suspended += 1;
        break;
      case 'PENDING_REVIEW':
        summary.pendingReview += 1;
        break;
      case 'RETIRED':
        summary.retired += 1;
        break;
      case 'DRAFT':
        summary.draft += 1;
        break;
      default:
        summary.other += 1;
        break;
    }
  }
  return summary;
}

export function summarizeDriverStatuses(
  drivers: ReadonlyArray<{ status: string }>,
): DriverStatusSummary {
  const summary: DriverStatusSummary = {
    total: drivers.length,
    active: 0,
    suspended: 0,
    disabled: 0,
    pendingReview: 0,
    invited: 0,
    other: 0,
  };
  for (const d of drivers) {
    switch (d.status) {
      case 'ACTIVE':
        summary.active += 1;
        break;
      case 'SUSPENDED':
        summary.suspended += 1;
        break;
      case 'DISABLED':
        summary.disabled += 1;
        break;
      case 'PENDING_REVIEW':
        summary.pendingReview += 1;
        break;
      case 'INVITED':
        summary.invited += 1;
        break;
      default:
        summary.other += 1;
        break;
    }
  }
  return summary;
}

function formatFleetBreakdown(t: TFunction, summary: FleetStatusSummary): string {
  const parts: string[] = [];
  if (summary.maintenance > 0) {
    parts.push(t('carrierOnboarding.statusCountMaintenance', { count: summary.maintenance }));
  }
  if (summary.suspended > 0) {
    parts.push(t('carrierOnboarding.statusCountSuspended', { count: summary.suspended }));
  }
  if (summary.pendingReview > 0) {
    parts.push(t('carrierOnboarding.statusCountPendingReview', { count: summary.pendingReview }));
  }
  if (summary.retired > 0) {
    parts.push(t('carrierOnboarding.statusCountRetired', { count: summary.retired }));
  }
  if (summary.draft > 0) {
    parts.push(t('carrierOnboarding.statusCountDraft', { count: summary.draft }));
  }
  return parts.join(', ');
}

function formatDriverBreakdown(t: TFunction, summary: DriverStatusSummary): string {
  const parts: string[] = [];
  if (summary.suspended > 0) {
    parts.push(t('carrierOnboarding.statusCountSuspended', { count: summary.suspended }));
  }
  if (summary.disabled > 0) {
    parts.push(t('carrierOnboarding.statusCountDisabled', { count: summary.disabled }));
  }
  if (summary.pendingReview > 0) {
    parts.push(t('carrierOnboarding.statusCountPendingReview', { count: summary.pendingReview }));
  }
  if (summary.invited > 0) {
    parts.push(t('carrierOnboarding.statusCountInvited', { count: summary.invited }));
  }
  return parts.join(', ');
}

/**
 * Context-aware explanation for why `fleetReady` is false:
 * distinguishes no vehicles yet vs. all vehicles suspended/in maintenance vs. active vehicles missing RWC/COI.
 */
export function getFleetBlockHint(t: TFunction, summary: FleetStatusSummary): string {
  if (summary.total === 0) {
    return t('carrierOnboarding.readyFleetPending');
  }
  if (summary.active === 0) {
    const breakdown = formatFleetBreakdown(t, summary);
    return breakdown
      ? t('carrierOnboarding.readyFleetNoneActiveWithBreakdown', {
          total: summary.total,
          breakdown,
        })
      : t('carrierOnboarding.readyFleetNoneActive', { total: summary.total });
  }
  return t('carrierOnboarding.readyFleetActiveMissingRwc', { active: summary.active });
}

/**
 * Context-aware explanation for why `driversReady` is false:
 * distinguishes no drivers yet vs. existing drivers suspended/disabled/pending/invited.
 */
export function getDriverBlockHint(t: TFunction, summary: DriverStatusSummary): string {
  if (summary.total === 0) {
    return t('carrierOnboarding.readyDriversPending');
  }
  const breakdown = formatDriverBreakdown(t, summary);
  return breakdown
    ? t('carrierOnboarding.readyDriversNoneActiveWithBreakdown', {
        total: summary.total,
        breakdown,
      })
    : t('carrierOnboarding.readyDriversNoneActive', { total: summary.total });
}
