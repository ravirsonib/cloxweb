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
  PENDING_GATES: 'Pending gates',
  ON_BREAK: 'On break',
  ON_TRIP: 'On trip',
  NHVR: 'Heavy vehicle safety',
  NHVR_REQUIRED: 'Safety acknowledgement required',
};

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
