/**
 * Single choke-point for 3-state Site Induction status display across Sender, Carrier, and Driver.
 */

export type SiteInductionMode = 'REQUIRED_AFTER_AWARD' | 'SHORTLIST_FIRST';
export type SiteInductionStatus = 'NOT_STARTED' | 'COMPLETED' | 'OVERDUE';

export function inductionStatusTone(
  status?: SiteInductionStatus | string | null,
): 'ok' | 'danger' | 'neutral' {
  switch (status) {
    case 'COMPLETED':
      return 'ok';
    case 'OVERDUE':
      return 'danger';
    case 'NOT_STARTED':
    default:
      return 'neutral';
  }
}

export function inductionStatusLabel(
  t: (key: string, opts?: Record<string, unknown>) => string,
  status?: SiteInductionStatus | string | null,
): string {
  switch (status) {
    case 'COMPLETED':
      return t('jobs.induction.statusCompleted', { defaultValue: 'Completed' });
    case 'OVERDUE':
      return t('jobs.induction.statusOverdue', { defaultValue: 'Overdue' });
    case 'NOT_STARTED':
    default:
      return t('jobs.induction.statusNotStarted', { defaultValue: 'Not started' });
  }
}
