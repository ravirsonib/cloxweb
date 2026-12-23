/** Map domain status strings to StatusPill tones. */

export type StatusTone = 'ok' | 'warn' | 'urgent' | 'danger' | 'info' | 'neutral';

/** Compliance case review lifecycle — each queue status has a distinct tone. */
export function complianceCaseStatusTone(status: string): StatusTone {
  switch (status) {
    case 'APPROVED':
      return 'ok';
    case 'REJECTED':
      return 'danger';
    case 'ESCALATED':
      return 'urgent';
    case 'INFO_REQUESTED':
      return 'warn';
    case 'OPEN':
      return 'info';
    case 'CLOSED':
    default:
      return 'neutral';
  }
}

/** Compliance document verification status. */
export function complianceDocStatusTone(status: string): StatusTone {
  switch (status) {
    case 'APPROVED':
      return 'ok';
    case 'REJECTED':
    case 'EXPIRED':
      return 'danger';
    case 'UNDER_REVIEW':
      return 'warn';
    case 'UPLOADED':
      return 'info';
    case 'UPLOAD_PENDING':
    default:
      return 'neutral';
  }
}

/** Marketplace / partner company lifecycle. */
export function companyStatusTone(status: string): StatusTone {
  switch (status) {
    case 'ACTIVE':
    case 'BID_ELIGIBLE':
      return 'ok';
    case 'SUSPENDED':
    case 'REJECTED':
      return 'danger';
    case 'INFO_REQUESTED':
    case 'PENDING_REVIEW':
    case 'PENDING_VERIFICATION':
      return 'warn';
    case 'PENDING_PAYMENT':
    case 'PENDING_COMPLIANCE_DOCS':
    case 'PENDING_SETTLEMENT_SETUP':
    case 'PENDING_FLEET_READINESS':
      return 'info';
    case 'DRAFT':
    default:
      return 'neutral';
  }
}

/** Admin partner user lifecycle. */
export function adminPartnerStatusTone(status: string): StatusTone {
  switch (status) {
    case 'ACTIVE':
      return 'ok';
    case 'REJECTED':
    case 'SUSPENDED':
      return 'danger';
    case 'PENDING_REVIEW':
      return 'warn';
    case 'INVITED':
    case 'PENDING_DOCS':
      return 'info';
    default:
      return 'neutral';
  }
}

/** Marketplace job lifecycle. */
export function jobStatusTone(status: string): StatusTone {
  switch (status) {
    case 'COMPLETED':
      return 'ok';
    case 'CANCELLED':
    case 'EXPIRED':
      return 'danger';
    case 'IN_TRANSIT':
    case 'ASSIGNED':
      return 'info';
    case 'PUBLISHED':
    case 'BIDDING':
      return 'warn';
    case 'DRAFT':
    default:
      return 'neutral';
  }
}

/** Job assignment lifecycle. */
export function assignmentStatusTone(status: string): StatusTone {
  switch (status) {
    case 'LOCKED':
    case 'COMPLETED':
      return 'ok';
    case 'CANCELLED':
      return 'danger';
    case 'PENDING':
      return 'warn';
    default:
      return 'neutral';
  }
}

/** Trip lifecycle. */
export function tripStatusTone(status: string): StatusTone {
  switch (status) {
    case 'COMPLETED':
      return 'ok';
    case 'CANCELLED':
    case 'BREAKDOWN':
      return 'danger';
    case 'IN_TRANSIT':
    case 'EN_ROUTE_PICKUP':
    case 'AT_PICKUP':
    case 'AT_DROPOFF':
      return 'info';
    case 'PENDING_GATES':
      return 'warn';
    default:
      return 'neutral';
  }
}

/** Proposal / bid lifecycle tone. */
export function proposalStatusTone(status: string): StatusTone {
  switch (status.toUpperCase()) {
    case 'ACCEPTED':
      return 'ok';
    case 'REJECTED':
    case 'EXPIRED':
    case 'WITHDRAWN':
      return 'neutral';
    case 'SUBMITTED':
    default:
      return 'info';
  }
}

/** Payment event lifecycle tone. */
export function paymentStatusTone(status: string): StatusTone {
  switch (status.toUpperCase()) {
    case 'SUCCEEDED':
    case 'PAID':
      return 'ok';
    case 'FAILED':
    case 'CANCELLED':
      return 'danger';
    case 'REFUNDED':
      return 'info';
    case 'PENDING':
    case 'PROCESSING':
    case 'REQUIRES_PAYMENT_METHOD':
    default:
      return 'warn';
  }
}

const VEHICLE_CLASS_FRIENDLY_LABELS: Record<string, string> = {
  MOTORBIKE: 'Motorbike / Scooter',
  CAR: 'Car / Courier',
  UTE: 'Ute (up to 1t)',
  VAN_SWB: 'Small Van (SWB)',
  VAN_MWB: 'Medium Van (MWB)',
  VAN_LWB: 'Large Van (LWB)',
  VAN: 'Large Van',
  RIGID_1_2T: 'Rigid 1–2t',
  RIGID_3T: 'Rigid 3t',
  RIGID_3_4T: 'Rigid 3–4t',
  RIGID_4_6T: 'Rigid 4–6t',
  RIGID_8_10T: 'Rigid 8–10t',
  RIGID_8_12T: 'Rigid 8–12t',
  RIGID_12_14: 'Rigid 12–14t',
  RIGID_14T: 'Rigid 14t',
  FLATBED: 'Flatbed / Tray',
  REEFER: 'Refrigerated Truck',
  CRANE: 'Crane Truck (Hiab)',
  SEMI: 'Semi-Trailer',
  CONTAINER: 'Container / Sideloader',
  BDOUBLE: 'B-Double',
  ROAD_TRAIN: 'Road Train',
};

/** Short layman-friendly truck class label (e.g. "RIGID_1_2T" -> "Rigid 1–2t", "UTE" -> "Ute (up to 1t)"). */
export function formatVehicleClassLabel(
  code: string | null | undefined,
  fallback = '—',
): string {
  const raw = code?.trim();
  if (!raw) return fallback;
  const upper = raw.toUpperCase();
  return VEHICLE_CLASS_FRIENDLY_LABELS[upper] ?? formatEnumLabel(raw, fallback);
}

const ENUM_ACRONYMS = new Set([
  'ABN',
  'ACN',
  'AFM',
  'AU',
  'BDE',
  'BFM',
  'COI',
  'DG',
  'EWD',
  'GPS',
  'GST',
  'HVNL',
  'ID',
  'KM',
  'KYB',
  'KYC',
  'PDF',
  'POD',
  'RCTI',
  'RWC',
  'SCA',
  'SLA',
]);

const ENUM_EXACT_OVERRIDES: Record<string, string> = {
  UNAVAILABLE_DRIVER_UNAVAILABLE: 'Driver unavailable',
  MISMATCH_DETECTED: 'Mismatch detected',
  LEDGER_MISMATCH: 'Ledger mismatch',
  PENDING_REVIEW: 'Pending review',
  INFO_REQUESTED: 'Info requested',
  IN_TRANSIT: 'In transit',
  AT_PICKUP: 'At pickup',
  AT_DROPOFF: 'At drop-off',
  EN_ROUTE_PICKUP: 'En route to pickup',
  PENDING_GATES: 'Ready to start',
  ON_BREAK: 'On break',
  ON_TRIP: 'On trip',
  NHVR: 'Heavy vehicle safety',
  NHVR_REQUIRED: 'Safety acknowledgement required',
  PER_KM: 'Per km',
  HOURLY: 'Hourly',
  PICKUP: 'Pickup',
  DROPOFF: 'Drop-off',
  SUBMITTED: 'Open bid',
  ACCEPTED: 'Accepted',
  REJECTED: 'Declined',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
  LOCKED: 'Paid & locked',
  SUCCEEDED: 'Paid',
  REQUIRES_PAYMENT_METHOD: 'Awaiting payment',
  PENDING_PAYMENT: 'Pending payment',
  FINALIZED: 'Signed & complete',
  BID_ELIGIBLE: 'Verified carrier',
  EXCLUSIVE: 'Added on top',
  INCLUSIVE: 'Included in bid',
  COMMISSION: 'Commission only',
  WEEKDAY_ORDINARY: 'Weekday standard',
  AFTERNOON: 'Afternoon shift',
  NIGHT: 'Night shift',
  SATURDAY: 'Saturday',
  SUNDAY: 'Sunday',
  PUBLIC_HOLIDAY: 'Public holiday',
  ...VEHICLE_CLASS_FRIENDLY_LABELS,
};

/** Format a route duration in minutes as a friendly AU layman label (e.g. 172 -> "2 hrs 52 mins"). */
export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes) || minutes < 0) return '—';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  const hLabel = hrs === 1 ? '1 hr' : `${hrs} hrs`;
  return mins > 0 ? `${hLabel} ${mins} mins` : hLabel;
}

/**
 * Shared human-readable formatter for backend SCREAMING_SNAKE_CASE enums.
 * Preserves AU freight acronyms (ABN, COI, RWC, POD, EWD, GST, etc.).
 */
export function formatEnumLabel(
  value: string | null | undefined,
  fallback = '—',
): string {
  const raw = value?.trim();
  if (!raw) return fallback;
  const upper = raw.toUpperCase();
  if (ENUM_EXACT_OVERRIDES[upper]) return ENUM_EXACT_OVERRIDES[upper];
  const words = raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  return words
    .map((word, idx) => {
      const upperWord = word.toUpperCase();
      if (ENUM_ACRONYMS.has(upperWord)) return upperWord;
      const lower = word.toLowerCase();
      return idx === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join(' ');
}
