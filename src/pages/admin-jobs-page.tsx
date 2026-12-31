import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { RevealCarrierButton } from '@/components/reveal-carrier-button';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  DollarSign,
  ExternalLink,
  FileText,
  ShieldCheck,
  Truck,
  User,
} from 'lucide-react';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import {
  assignmentStatusTone,
  complianceDocStatusTone,
  formatDurationMinutes,
  formatEnumLabel,
  formatVehicleClassLabel,
  jobStatusTone,
  paymentStatusTone,
  proposalStatusTone,
  tripStatusTone,
} from '@/lib/status-tone';
import { formatStopNumber, formatStopTypeLabel } from '@/lib/trip-stops';
import {
  Button,
  CardCollection,
  DataCard,
  DataTable,
  InfoHint,
  Money,
  Notice,
  PaginationBar,
  RefCodeBadge,
  Select,
  StatusPill,
  ViewModeToggle,
  useConfirm,
  useDataViewMode,
  useTableSort,
  useToast,
} from '@/components/ui';
import {
  downloadBlob,
  fetchTripDocumentBlob,
  fetchTripStopDocumentBlob,
  getAdminJob,
  getErrorDetail,
  hardDeleteAdminJob,
  listAdminJobs,
  openDocumentContent,
  softDeleteAdminJob,
  type AdminJobDocMeta,
  type AdminJobListItem,
} from '@/lib/api';
import type { AdminEstimateBreakdown } from '@/lib/api/admin';
import type { TripDocumentKind, TripStopDocumentKind } from '@/lib/api/trips';
import { cn } from '@/lib/cn';
import { formatDollars } from '@/lib/currency';
import { formatDateTime } from '@/lib/leads';
import { AdminRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';

function customerHref(
  companyId: string,
  opts?: { tab?: 'drivers' | 'vehicles' | 'documents'; driverId?: string; vehicleId?: string },
) {
  const params = new URLSearchParams();
  if (opts?.tab) params.set('tab', opts.tab);
  if (opts?.driverId) params.set('driverId', opts.driverId);
  if (opts?.vehicleId) params.set('vehicleId', opts.vehicleId);
  const qs = params.toString();
  return qs ? `/customers/${companyId}?${qs}` : `/customers/${companyId}`;
}

function PartyLink({
  to,
  children,
  className,
}: {
  to: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      to={to}
      className={cn(
        'inline-flex items-center gap-1 font-semibold text-clox-orange underline-offset-2 hover:underline',
        className,
      )}
    >
      <span className="min-w-0 truncate">{children}</span>
      <ExternalLink className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
    </Link>
  );
}

function DocRow({
  label,
  doc,
  onView,
  viewing,
}: {
  label: string;
  doc: AdminJobDocMeta;
  onView: (id: string) => void;
  viewing: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 px-3 py-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-xs font-semibold text-clox-ink">{label}</p>
          <StatusPill tone={complianceDocStatusTone(doc.status)}>
            {formatEnumLabel(doc.status)}
          </StatusPill>
        </div>
        <p className="mt-0.5 truncate font-mono text-[11px] text-clox-mute">
          {doc.originalFilename || formatEnumLabel(doc.docType)}
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={viewing}
        onClick={() => onView(doc.id)}
      >
        {viewing ? '…' : 'View'}
      </Button>
    </div>
  );
}

const JOB_STATUSES = [
  'DRAFT',
  'PUBLISHED',
  'BIDDING',
  'ASSIGNED',
  'IN_TRANSIT',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
] as const;

function estimateLabel(cents: number | null | undefined, dash: string) {
  if (cents == null) return dash;
  return formatDollars(cents);
}

function formatQty(value: number, unit: 'km' | 'hr'): string {
  const rounded = Math.round(value * 100) / 100;
  return unit === 'hr' ? `${rounded} hr${rounded === 1 ? '' : 's'}` : `${rounded} km`;
}

function formatLabourPeriodLabel(
  periodCode: string | null | undefined,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  switch ((periodCode ?? '').toUpperCase()) {
    case 'AFTERNOON':
      return t('adminJobs.labourPeriodAfternoon', {
        defaultValue: 'Afternoon shift (6:30 pm – 12:30 am)',
      });
    case 'NIGHT':
      return t('adminJobs.labourPeriodNight', {
        defaultValue: 'Night shift (12:30 am – 8:30 am)',
      });
    case 'SATURDAY':
      return t('adminJobs.labourPeriodSaturday', { defaultValue: 'Saturday' });
    case 'SUNDAY':
      return t('adminJobs.labourPeriodSunday', { defaultValue: 'Sunday' });
    case 'PUBLIC_HOLIDAY':
      return t('adminJobs.labourPeriodPublicHoliday', { defaultValue: 'Public holiday' });
    case 'MIXED':
      return t('adminJobs.labourPeriodMixed', { defaultValue: 'Multiple shift windows' });
    default:
      return periodCode ? formatEnumLabel(periodCode) : '';
  }
}

function formatLabourUpliftDetail(
  rfBreakdown: Record<string, unknown> | null | undefined,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string | null {
  if (!rfBreakdown || typeof rfBreakdown !== 'object') return null;
  const hourlyFloor =
    typeof rfBreakdown.hourlyFloorCents === 'number' && Number.isFinite(rfBreakdown.hourlyFloorCents)
      ? rfBreakdown.hourlyFloorCents
      : null;
  const rawBlocks = Array.isArray(rfBreakdown.hourBlocks) ? rfBreakdown.hourBlocks : null;
  if (rawBlocks && rawBlocks.length > 0) {
    type BlockGroup = {
      periodCode: string;
      multiplier: number;
      hours: number;
      addPerHrCents: number | null;
    };
    const groups = new Map<string, BlockGroup>();
    for (const entry of rawBlocks) {
      if (!entry || typeof entry !== 'object') continue;
      const b = entry as Record<string, unknown>;
      const mult = typeof b.multiplier === 'number' && Number.isFinite(b.multiplier) ? b.multiplier : 1;
      const period = typeof b.periodCode === 'string' ? b.periodCode : '';
      const hrs = typeof b.blockHours === 'number' && Number.isFinite(b.blockHours) ? b.blockHours : 0;
      if (mult <= 1 || hrs <= 0 || !period || period === 'WEEKDAY_ORDINARY') continue;
      const loadedHr =
        typeof b.loadedHourlyFloorCents === 'number' && Number.isFinite(b.loadedHourlyFloorCents)
          ? b.loadedHourlyFloorCents
          : null;
      const addPerHr =
        hourlyFloor != null && loadedHr != null && loadedHr > hourlyFloor
          ? loadedHr - hourlyFloor
          : null;
      const key = `${period}|${mult}`;
      const existing = groups.get(key);
      if (existing) {
        existing.hours = Math.round((existing.hours + hrs) * 100) / 100;
      } else {
        groups.set(key, {
          periodCode: period,
          multiplier: mult,
          hours: Math.round(hrs * 100) / 100,
          addPerHrCents: addPerHr,
        });
      }
    }
    if (groups.size > 0) {
      return [...groups.values()]
        .map((g) => {
          const label = formatLabourPeriodLabel(g.periodCode, t);
          const hrsText = formatQty(g.hours, 'hr');
          const ratePart =
            g.addPerHrCents != null
              ? ` × +${formatDollars(g.addPerHrCents)}/hr`
              : '';
          return `${label} · ${hrsText}${ratePart} (×${g.multiplier})`;
        })
        .join(' + ');
    }
  }

  const periodCode = typeof rfBreakdown.labourPeriodCode === 'string' ? rfBreakdown.labourPeriodCode : null;
  const mult =
    typeof rfBreakdown.labourMultiplier === 'number' && Number.isFinite(rfBreakdown.labourMultiplier)
      ? rfBreakdown.labourMultiplier
      : null;
  if (!periodCode || periodCode === 'WEEKDAY_ORDINARY') return null;
  const label = formatLabourPeriodLabel(periodCode, t);
  const loadedHr =
    typeof rfBreakdown.loadedHourlyFloorCents === 'number' &&
    Number.isFinite(rfBreakdown.loadedHourlyFloorCents)
      ? rfBreakdown.loadedHourlyFloorCents
      : null;
  const hoursCharged =
    typeof rfBreakdown.hoursCharged === 'number' && Number.isFinite(rfBreakdown.hoursCharged)
      ? rfBreakdown.hoursCharged
      : null;
  const multPart = mult != null && mult > 1 ? ` (×${mult})` : '';
  if (
    rfBreakdown.mode === 'HOURLY' &&
    hoursCharged != null &&
    hoursCharged > 0 &&
    hourlyFloor != null &&
    loadedHr != null &&
    loadedHr > hourlyFloor
  ) {
    return `${label} · ${formatQty(hoursCharged, 'hr')} × +${formatDollars(loadedHr - hourlyFloor)}/hr${multPart}`;
  }
  return `${label}${multPart}`;
}

function EstimateBreakdownPanel({
  breakdown,
  storedEstimateIncGstCents,
  rateFloorBreakdown,
}: {
  breakdown: AdminEstimateBreakdown;
  storedEstimateIncGstCents: number | null;
  rateFloorBreakdown?: Record<string, unknown> | null;
}) {
  const { t } = useTranslation('common');
  const unitLabel = breakdown.unit === 'hr' ? '/hr' : '/km';
  const baseSourceLabel =
    breakdown.baseSource === 'CLASS_MIN_BASE'
      ? t('adminJobs.ebClassMinApplied', { defaultValue: 'Class minimum base applied' })
      : breakdown.baseSource === 'GLOBAL_MIN_BASE'
        ? t('adminJobs.ebGlobalMinApplied', { defaultValue: 'Platform minimum base applied' })
        : t('adminJobs.ebRateApplied', { defaultValue: 'Distance / hours rate applied' });

  return (
    <div className="mt-4 rounded-clox-sm border border-clox-border bg-clox-surface-alt/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-clox-ink">
            {t('adminJobs.ebTitle', { defaultValue: 'Estimate Calculation Breakdown' })}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-clox-mute">
            <span>
              {t('adminJobs.ebSubtitle', {
                defaultValue: 'Priced for: {{cls}} (min. required truck) · {{model}}',
                cls: formatVehicleClassLabel(breakdown.pricingVehicleClass),
                model: formatEnumLabel(breakdown.pricingModel),
              })}
              {breakdown.usedLegacyFallback ? ' · platform fallback rate' : ''}
              {breakdown.pricingModel === 'HOURLY' && breakdown.routeFatigueBreakMinutes
                ? ` · includes ${breakdown.routeFatigueBreakMinutes} min fatigue break`
                : ''}
            </span>
            <InfoHint
              label="Pricing class explanation"
              text={t('adminJobs.ebPricingClassHint', {
                defaultValue:
                  'CLOX calculates the sender’s estimate and rate floor using the minimum truck class required for the cargo. If a carrier bids with a larger truck, their quoted bid sets the final price.',
              })}
            />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {breakdown.floorApplied ? (
            <StatusPill tone="warn">
              {t('adminJobs.ebFloorAppliedPill', { defaultValue: 'Hard floor applied' })}
            </StatusPill>
          ) : null}
          {breakdown.isReconstructed ? (
            <StatusPill tone="neutral">
              {t('adminJobs.ebReconstructedPill', {
                defaultValue: 'Reconstructed (pre-snapshot)',
              })}
            </StatusPill>
          ) : (
            <StatusPill tone="ok">
              {t('adminJobs.ebSnapshotPill', { defaultValue: 'Saved snapshot' })}
            </StatusPill>
          )}
        </div>
      </div>

      {breakdown.storedMismatch && storedEstimateIncGstCents != null ? (
        <p className="mt-2 rounded border border-amber-300 bg-amber-50/80 px-2.5 py-1.5 text-xs text-amber-900">
          {t('adminJobs.ebMismatchNote', {
            defaultValue:
              'Pricing rules, uplifts, or GST settings have changed since this pre-snapshot job was created. Under current rules this would estimate at {{reconstructed}}, while the original stored estimate on this job remains {{stored}}.',
            reconstructed: formatDollars(breakdown.finalIncGstCents),
            stored: formatDollars(storedEstimateIncGstCents),
          })}
        </p>
      ) : null}

      <div className="mt-3 divide-y divide-clox-border-soft text-xs">
        {(() => {
          const hasGst = breakdown.gstPercent > 0;
          const taxTag = hasGst ? ' ex GST' : '';
          const marketGstCents = Math.max(
            0,
            breakdown.modifiedMarketIncGstCents - breakdown.modifiedMarketExGstCents,
          );
          return (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <div>
                  <span className="font-medium text-clox-ink">
                    {t('adminJobs.ebStepBaseRate', { defaultValue: '1. Base rate' })}
                  </span>
                  <span className="ml-2 font-mono text-clox-mute">
                    {formatQty(breakdown.quantity, breakdown.unit)} ×{' '}
                    {formatDollars(breakdown.unitRateExGstCents)}
                    {unitLabel}
                    {taxTag}
                  </span>
                </div>
                <span className="font-mono font-medium tabular-nums text-clox-ink">
                  {formatDollars(breakdown.rawLineExGstCents)}
                  {taxTag}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <div>
                  <span className="font-medium text-clox-ink">
                    {t('adminJobs.ebStepMinBase', { defaultValue: '2. Minimum base check' })}
                  </span>
                  <span className="ml-2 text-clox-mute">
                    {baseSourceLabel} (class min {formatDollars(breakdown.classMinBaseExGstCents)},
                    platform min {formatDollars(breakdown.globalMinBaseExGstCents)})
                  </span>
                </div>
                <span className="font-mono font-medium tabular-nums text-clox-ink">
                  {formatDollars(breakdown.baseExGstCents)}
                  {taxTag}
                </span>
              </div>

              {breakdown.labourAddExGstCents > 0 ? (
                <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-clox-ink">
                      {t('adminJobs.ebStepLabour', {
                        defaultValue: 'After-hours / weekend labour uplift',
                      })}
                    </span>
                    <InfoHint
                      label="Labour uplift explanation"
                      text={t('adminJobs.ebLabourHint', {
                        defaultValue:
                          'Applied automatically when pickup or driving hours fall in Australian after-hours, weekend, or public holiday award windows (rate-floor labour schedule).',
                      })}
                    />
                    {(() => {
                      const labourDetail = formatLabourUpliftDetail(rateFloorBreakdown, t);
                      return labourDetail ? (
                        <span className="ml-0.5 font-mono text-clox-mute">
                          {labourDetail}
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <span className="font-mono font-medium tabular-nums text-clox-ink">
                    +{formatDollars(breakdown.labourAddExGstCents)}
                    {taxTag}
                  </span>
                </div>
              ) : null}

              {breakdown.bodyLoadingPct > 0 ? (
                <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <div>
                    <span className="font-medium text-clox-ink">
                      {t('adminJobs.ebStepBodyLoading', {
                        defaultValue: 'Specialised body / load loading',
                      })}
                    </span>
                    <span className="ml-2 font-mono text-clox-mute">+{breakdown.bodyLoadingPct}%</span>
                  </div>
                  <span className="font-mono font-medium tabular-nums text-clox-ink">
                    +{formatDollars(breakdown.bodyLoadingExGstCents)}
                    {taxTag}
                  </span>
                </div>
              ) : null}

              {hasGst ? (
                <>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                    <span className="font-medium text-clox-ink">
                      {t('adminJobs.ebStepSubtotalExGst', {
                        defaultValue: 'Subtotal (ex GST)',
                      })}
                    </span>
                    <span className="font-mono font-medium tabular-nums text-clox-ink">
                      {formatDollars(breakdown.modifiedMarketExGstCents)} ex GST
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-clox-ink">
                        {t('adminJobs.ebStepGstLine', {
                          defaultValue: '3. GST ({{gst}}%)',
                          gst: breakdown.gstPercent,
                        })}
                      </span>
                      <InfoHint
                        label="Platform GST explanation"
                        text={t('adminJobs.ebGstHint', {
                          defaultValue:
                            'Australian GST applied by CLOX under the Principal model based on Platform Settings (GST Rate % and CLOX GST-Registered status).',
                        })}
                      />
                    </div>
                    <span className="font-mono font-medium tabular-nums text-clox-ink">
                      +{formatDollars(marketGstCents)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                    <span className="font-medium text-clox-ink">
                      {t('adminJobs.ebStepMarketIncGst', {
                        defaultValue: 'Market estimate (inc GST)',
                      })}
                    </span>
                    <span className="font-mono font-medium tabular-nums text-clox-ink">
                      {formatDollars(breakdown.modifiedMarketIncGstCents)} inc GST
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-clox-ink">
                      {t('adminJobs.ebStepNoGstLine', {
                        defaultValue: '3. GST (0% — No GST applied)',
                      })}
                    </span>
                    <InfoHint
                      label="No GST explanation"
                      text={t('adminJobs.ebNoGstHint', {
                        defaultValue:
                          'Platform GST is currently 0% (or CLOX GST registration is turned off in Platform Settings), so no GST is added to this job.',
                      })}
                    />
                  </div>
                  <span className="font-mono font-medium tabular-nums text-clox-mute">
                    {formatDollars(0)}
                  </span>
                </div>
              )}

              {breakdown.rateFloorIncGstCents != null ? (
                <div className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-clox-ink">
                      {t('adminJobs.ebStepRateFloor', { defaultValue: '4. Hard rate floor check' })}
                    </span>
                    <InfoHint
                      label="Hard rate floor explanation"
                      text={t('adminJobs.ebRateFloorHint', {
                        defaultValue:
                          'Minimum sustainable cost-recovery floor for this route and vehicle class. Carrier bids cannot go below this floor.',
                      })}
                    />
                    <span className="ml-1 text-clox-mute">
                      {breakdown.floorApplied
                        ? t('adminJobs.ebFloorLifted', {
                            defaultValue: 'Floor exceeded market estimate — estimate lifted to floor',
                          })
                        : t('adminJobs.ebFloorCleared', {
                            defaultValue: 'Market estimate clears hard rate floor',
                          })}
                    </span>
                  </div>
                  <span className="font-mono font-medium tabular-nums text-clox-ink">
                    {formatDollars(breakdown.rateFloorIncGstCents)}
                    {hasGst ? ' inc GST' : ''}
                  </span>
                </div>
              ) : null}

              <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2.5 font-semibold">
                <div className="text-clox-ink">
                  {breakdown.storedMismatch && storedEstimateIncGstCents != null
                    ? t('adminJobs.ebStepFinalReconstructed', {
                        defaultValue: 'Reconstructed Estimate (current rules)',
                      })
                    : t('adminJobs.ebStepFinal', { defaultValue: 'Final Sender Estimate' })}
                  <span className="ml-2 font-mono text-[11px] font-normal text-clox-mute">
                    {hasGst
                      ? `${formatDollars(breakdown.finalExGstCents)} ex GST + ${formatDollars(breakdown.finalGstCents)} GST (${breakdown.gstPercent}%)`
                      : t('adminJobs.noGstAppliedShort', { defaultValue: 'No GST (0%)' })}
                  </span>
                </div>
                <span className="font-mono text-sm font-bold tabular-nums text-clox-ink">
                  {formatDollars(breakdown.finalIncGstCents)}{' '}
                  {hasGst ? 'inc GST' : '(no GST)'}
                </span>
              </div>
              {breakdown.storedMismatch && storedEstimateIncGstCents != null ? (
                <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2 text-xs font-semibold">
                  <span className="text-clox-ink">
                    {t('adminJobs.ebStepStoredEstimate', {
                      defaultValue: 'Original Stored Job Estimate (unchanged)',
                    })}
                  </span>
                  <span className="font-mono text-sm font-bold tabular-nums text-clox-ink">
                    {formatDollars(storedEstimateIncGstCents)}
                  </span>
                </div>
              ) : null}
            </>
          );
        })()}
      </div>
    </div>
  );
}

function RateFloorDetailsPanel({ breakdown }: { breakdown: Record<string, unknown> }) {
  const { t } = useTranslation('common');
  const num = (k: string): number | null =>
    typeof breakdown[k] === 'number' && Number.isFinite(breakdown[k] as number)
      ? (breakdown[k] as number)
      : null;
  const str = (k: string): string | null =>
    typeof breakdown[k] === 'string' && (breakdown[k] as string).trim()
      ? (breakdown[k] as string).trim()
      : null;

  const mode = str('mode');
  const vehicleClassCode = str('vehicleClassCode');
  const kmFloorCents = num('kmFloorCents');
  const appliedKmRateCents = num('appliedKmRateCents');
  const hourlyFloorCents = num('hourlyFloorCents');
  const loadedHourlyFloorCents = num('loadedHourlyFloorCents');
  const distanceKm = num('distanceKm');
  const hoursCharged = num('hoursCharged');
  const minHours = num('minHours');
  const minKmChargeKm = num('minKmChargeKm');
  const fuelAdjCentsPerKm = num('fuelAdjCentsPerKm');
  const dieselCpl = num('dieselCpl');
  const referenceDieselCpl = num('referenceDieselCpl');
  const labourPeriodCode = str('labourPeriodCode');
  const labourMultiplier = num('labourMultiplier');
  const labourAddCents = num('labourAddCents');
  const bodyCode = str('bodyCode');
  const bodyLoadingPct = num('bodyLoadingPct');
  const bodyAddCents = num('bodyAddCents');
  const baseFloorExGstCents = num('baseFloorExGstCents');
  const floorExGstCents = num('floorExGstCents');
  const isBackhaul = breakdown.backhaul === true;

  const rows: Array<{ label: string; value: string }> = [];
  if (vehicleClassCode) {
    rows.push({ label: 'Truck class used', value: formatVehicleClassLabel(vehicleClassCode) });
  }
  if (mode) {
    rows.push({ label: 'Pricing model', value: formatEnumLabel(mode) });
  }
  if (mode === 'HOURLY') {
    if (hourlyFloorCents != null) {
      rows.push({ label: 'Base hourly floor', value: `${formatDollars(hourlyFloorCents)}/hr` });
    }
    if (loadedHourlyFloorCents != null && loadedHourlyFloorCents !== hourlyFloorCents) {
      rows.push({
        label: 'Hourly rate after shift loading',
        value: `${formatDollars(loadedHourlyFloorCents)}/hr`,
      });
    }
    if (hoursCharged != null) {
      rows.push({
        label: 'Billable hours',
        value:
          minHours != null
            ? `${hoursCharged} hrs (min. ${minHours} hrs)`
            : `${hoursCharged} hrs`,
      });
    }
  } else {
    if (kmFloorCents != null) {
      rows.push({ label: 'Base per-km floor', value: `${formatDollars(kmFloorCents)}/km` });
    }
    if (appliedKmRateCents != null && appliedKmRateCents !== kmFloorCents) {
      rows.push({
        label: isBackhaul ? 'Applied per-km rate (backhaul)' : 'Applied per-km rate',
        value: `${formatDollars(appliedKmRateCents)}/km`,
      });
    }
    if (distanceKm != null) {
      rows.push({
        label: 'Route distance',
        value:
          minKmChargeKm != null
            ? `${Math.round(distanceKm * 10) / 10} km (min. ${minKmChargeKm} km)`
            : `${Math.round(distanceKm * 10) / 10} km`,
      });
    }
    if (fuelAdjCentsPerKm != null && Math.abs(fuelAdjCentsPerKm) > 0.001) {
      const sign = fuelAdjCentsPerKm > 0 ? '+' : '';
      const dieselNote =
        dieselCpl != null && referenceDieselCpl != null
          ? ` (diesel ${dieselCpl}c vs ${referenceDieselCpl}c/L ref)`
          : '';
      rows.push({
        label: 'Fuel adjustment',
        value: `${sign}${(fuelAdjCentsPerKm / 100).toFixed(3)} A$/km${dieselNote}`,
      });
    }
  }
  if (labourAddCents != null && labourAddCents > 0) {
    const detail =
      formatLabourUpliftDetail(breakdown, t) ||
      `${labourPeriodCode ? formatLabourPeriodLabel(labourPeriodCode, t) : 'After-hours / weekend'}${
        labourMultiplier != null && labourMultiplier !== 1 ? ` (×${labourMultiplier})` : ''
      }`;
    rows.push({
      label: 'Labour / shift loading',
      value: `+${formatDollars(labourAddCents)} · ${detail}`,
    });
  }
  if (bodyAddCents != null && bodyAddCents > 0) {
    const bodyLabel = bodyCode && bodyCode !== 'DRY' ? formatEnumLabel(bodyCode) : 'Specialised body';
    rows.push({
      label: 'Specialised body loading',
      value: `+${formatDollars(bodyAddCents)} (${bodyLabel}${bodyLoadingPct ? ` +${bodyLoadingPct}%` : ''})`,
    });
  }
  if (baseFloorExGstCents != null && baseFloorExGstCents !== floorExGstCents) {
    rows.push({ label: 'Base floor subtotal', value: formatDollars(baseFloorExGstCents) });
  }
  if (floorExGstCents != null) {
    rows.push({ label: 'Final hard floor (ex GST)', value: formatDollars(floorExGstCents) });
  }

  if (rows.length === 0) {
    return (
      <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-clox-mute">
        {JSON.stringify(breakdown, null, 2)}
      </pre>
    );
  }

  return (
    <dl className="mt-2.5 grid grid-cols-1 gap-x-6 gap-y-1.5 border-t border-clox-border-soft pt-2.5 sm:grid-cols-2">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-2 text-xs">
          <dt className="text-clox-mute">{r.label}</dt>
          <dd className="text-right font-mono font-medium text-clox-ink">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AdminJobsPage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const confirm = useConfirm();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useDataViewMode('admin-jobs', 'list');
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Number(searchParams.get('page') || '1') || 1;
  const q = searchParams.get('q') || '';
  const status = searchParams.get('status') || '';
  const [searchDraft, setSearchDraft] = useState(q);

  const query = useMemo(
    () => ({
      page,
      pageSize: 20,
      q: q || undefined,
      status: status || undefined,
    }),
    [page, q, status],
  );

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setSearchParams(next);
  }

  function applySearch() {
    updateFilter('q', searchDraft.trim());
  }

  const jobsQuery = useQuery({
    queryKey: ['admin', 'jobs', query],
    queryFn: ({ signal }) => listAdminJobs(query, { signal }),
    enabled: role === AdminRole.SUPER_ADMIN,
  });

  const hardDelete = useMutation({
    mutationFn: (id: string) => hardDeleteAdminJob(id),
    onSuccess: async () => {
      toast.success(t('adminJobs.hardDeleteSuccess'));
      await queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const softDelete = useMutation({
    mutationFn: (id: string) => softDeleteAdminJob(id),
    onSuccess: async () => {
      toast.success(t('adminJobs.softDeleteSuccess'));
      await queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  if (role !== AdminRole.SUPER_ADMIN) return <Navigate to="/" replace />;
  if (jobsQuery.isLoading) return <LoadingBlock label={t('adminJobs.loadingList')} />;

  const items = jobsQuery.data?.items ?? [];
  const totalPages = jobsQuery.data?.totalPages ?? 1;

  async function onHardDelete(job: AdminJobListItem) {
    if (!job.canHardDelete) {
      toast.warn(t('adminJobs.hardDeleteDisabled'));
      return;
    }
    const ok = await confirm({
      title: t('adminJobs.hardDeleteTitle'),
      description: t('adminJobs.hardDeleteBody'),
      confirmLabel: t('adminJobs.hardDeleteConfirm'),
      tone: 'destructive',
    });
    if (ok) hardDelete.mutate(job.id);
  }

  async function onSoftDelete(job: AdminJobListItem) {
    if (!job.canSoftDelete) {
      toast.warn(t('adminJobs.softDeleteDisabled'));
      return;
    }
    const ok = await confirm({
      title: t('adminJobs.softDeleteTitle'),
      description: t('adminJobs.softDeleteBody'),
      confirmLabel: t('adminJobs.softDeleteConfirm'),
      tone: 'destructive',
    });
    if (ok) softDelete.mutate(job.id);
  }

  return (
    <div className="space-y-6">
      {/* Header with Title and View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink sm:text-3xl">
            {t('adminJobs.title')}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-clox-mute">
            {t('adminJobs.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ViewModeToggle value={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="grid gap-3 rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,16rem)_auto] sm:items-end">
        <label className="mb-0 block">
          <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
            {t('search')}
          </span>
          <input
            className="clox-field-control"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applySearch();
            }}
            placeholder={t('adminJobs.searchPlaceholder')}
          />
        </label>
        <Select
          className="mb-0"
          label={t('adminJobs.colStatus')}
          value={status}
          onChange={(e) => updateFilter('status', e.target.value)}
        >
          <option value="">{t('adminJobs.allStatuses')}</option>
          {JOB_STATUSES.map((s) => (
            <option key={s} value={s}>
              {formatEnumLabel(s)}
            </option>
          ))}
        </Select>
        <Button type="button" variant="primary" onClick={applySearch}>
          {t('search')}
        </Button>
      </div>

      {jobsQuery.isError ? (
        <Notice tone="error">
          {getErrorDetail(jobsQuery.error)}
        </Notice>
      ) : null}

      {/* Empty State */}
      {items.length === 0 && !jobsQuery.isError ? (
        <div className="mt-8">
          <EmptyBlock
            title={t('adminJobs.emptyTitle')}
            description={t('adminJobs.emptyHint')}
          />
        </div>
      ) : viewMode === 'grid' ? (
        /* ─── Grid View ─── */
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((job) => {
            const jobTitle = job.title || t('adminJobs.untitledJob', { defaultValue: 'Shipment' });
            return (
              <div
                key={job.id}
                className="group flex flex-col justify-between rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-clox-orange/60 hover:shadow-clox-2"
              >
                <div>
                  {/* Top Bar: Title & Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/admin-jobs/${job.id}`}
                        className="font-display font-semibold text-clox-ink transition-colors hover:text-clox-orange"
                      >
                        {jobTitle}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <RefCodeBadge code={job.refCode} fallbackId={job.id} />
                        {job.poReference ? (
                          <span className="font-mono text-[11px] text-clox-mute">
                            PO {job.poReference}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <StatusPill tone={jobStatusTone(job.status)}>
                      {formatEnumLabel(job.status)}
                    </StatusPill>
                  </div>

                  {/* Pricing Model & Class Badges */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-clox-mute">
                    <span className="rounded bg-clox-surface-alt px-2 py-0.5 font-medium">
                      {formatEnumLabel(job.pricingModel)}
                    </span>
                    {job.proposalCount > 0 ? (
                      <span className="rounded bg-clox-surface-alt px-2 py-0.5 text-clox-mute">
                        {t('adminJobs.proposals')}: {job.proposalCount}
                      </span>
                    ) : null}
                  </div>

                  {/* Sender Details */}
                  <div className="mt-3.5 flex items-center gap-2 text-xs text-clox-mute">
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-clox-faint" />
                    <span className="truncate font-medium text-clox-ink">
                      {job.senderCompany.legalName}
                    </span>
                  </div>

                  {/* Assignment / Carrier */}
                  {job.assignment ? (
                    <div className="mt-2 flex items-center gap-2 text-xs text-clox-mute">
                      <Truck className="h-3.5 w-3.5 shrink-0 text-clox-faint" />
                      <span className="truncate">
                        {job.assignment.carrierCompany?.legalName || t('adminJobs.colAssignment')}
                      </span>
                      <StatusPill tone={assignmentStatusTone(job.assignment.status)}>
                        {formatEnumLabel(job.assignment.status)}
                      </StatusPill>
                    </div>
                  ) : null}

                  {/* Trip Execution Status */}
                  {job.trip?.status ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <StatusPill tone={tripStatusTone(job.trip.status)}>
                        {t(`tripStatuses.${job.trip.status}`, {
                          defaultValue: formatEnumLabel(job.trip.status),
                        })}
                      </StatusPill>
                      {job.trip.podAwaitingExit ? (
                        <StatusPill tone="info">
                          {t('adminJobs.podAwaitingExitPill')}
                        </StatusPill>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Financial & Created metadata */}
                  <div className="mt-4 border-t border-clox-border-soft pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-clox-mute">{t('adminJobs.colEstimate')}</span>
                      <span className="font-display text-base font-bold text-clox-ink">
                        {estimateLabel(job.estimateIncGstCents, t('dash'))}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-clox-faint">
                      <Calendar className="h-3 w-3 shrink-0" />
                      <span>{formatDateTime(job.createdAt)}</span>
                    </div>
                  </div>
                </div>

                {/* Card Actions */}
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-clox-border-soft pt-3">
                  <Link
                    to={`/admin-jobs/${job.id}`}
                    className="clox-btn clox-btn-primary inline-flex flex-1 items-center justify-center py-1.5 text-xs font-semibold"
                  >
                    {t('adminJobs.view')}
                  </Link>
                  {job.assignment ? <RevealCarrierButton jobId={job.id} /> : null}
                  <Button
                    type="button"
                    variant="warn"
                    size="sm"
                    disabled={!job.canSoftDelete || softDelete.isPending}
                    title={
                      job.canSoftDelete ? undefined : t('adminJobs.softDeleteDisabled')
                    }
                    onClick={() => void onSoftDelete(job)}
                  >
                    {t('adminJobs.softDelete')}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={!job.canHardDelete || hardDelete.isPending}
                    title={
                      job.canHardDelete ? undefined : t('adminJobs.hardDeleteDisabled')
                    }
                    onClick={() => void onHardDelete(job)}
                  >
                    {t('adminJobs.hardDelete')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* ─── List View ─── */
        <div>
          {/* Desktop Table View */}
          <div className="hidden md:block">
            <DataTable
              minWidthClassName="min-w-[62rem]"
              headers={[
                t('adminJobs.colJob'),
                t('adminJobs.colStatus'),
                t('adminJobs.colSender'),
                t('adminJobs.colAssignment'),
                t('adminJobs.colTrip'),
                t('adminJobs.colEstimate'),
                t('adminJobs.colCreated'),
                t('adminJobs.colActions'),
              ]}
            >
              {items.map((job) => {
                const jobTitle = job.title || t('adminJobs.untitledJob', { defaultValue: 'Shipment' });
                return (
                  <tr
                    key={job.id}
                    className="border-t border-clox-border-soft transition-colors hover:bg-clox-surface-alt/60"
                  >
                    {/* Job Title & Pricing */}
                    <td className="px-4 py-3.5">
                      <Link
                        to={`/admin-jobs/${job.id}`}
                        className="font-medium text-clox-orange hover:underline"
                      >
                        {jobTitle}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-clox-mute">
                        <RefCodeBadge code={job.refCode} fallbackId={job.id} />
                        <span>{formatEnumLabel(job.pricingModel)}</span>
                      </div>
                    </td>

                    {/* Job Status */}
                    <td className="px-4 py-3.5">
                      <StatusPill tone={jobStatusTone(job.status)}>
                        {formatEnumLabel(job.status)}
                      </StatusPill>
                    </td>

                    {/* Sender Company */}
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-clox-ink">{job.senderCompany.legalName}</div>
                      <div className="text-xs text-clox-mute">{job.senderCompany.email || t('dash')}</div>
                    </td>

                    {/* Assignment */}
                    <td className="px-4 py-3.5">
                      {job.assignment ? (
                        <div className="space-y-1">
                          <StatusPill tone={assignmentStatusTone(job.assignment.status)}>
                            {formatEnumLabel(job.assignment.status)}
                          </StatusPill>
                          {job.assignment.carrierCompany ? (
                            <div className="text-xs text-clox-mute">
                              {job.assignment.carrierCompany.legalName}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-sm text-clox-faint">{t('dash')}</span>
                      )}
                    </td>

                    {/* Trip Status */}
                    <td className="px-4 py-3.5">
                      {job.trip?.status ? (
                        <div className="space-y-1">
                          <StatusPill tone={tripStatusTone(job.trip.status)}>
                            {t(`tripStatuses.${job.trip.status}`, {
                              defaultValue: formatEnumLabel(job.trip.status),
                            })}
                          </StatusPill>
                          {job.trip.podAwaitingExit ? (
                            <StatusPill tone="info">
                              {t('adminJobs.podAwaitingExitPill')}
                            </StatusPill>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-sm text-clox-faint">{t('dash')}</span>
                      )}
                    </td>

                    {/* Estimate */}
                    <td className="px-4 py-3.5 font-medium text-clox-ink">
                      {estimateLabel(job.estimateIncGstCents, t('dash'))}
                    </td>

                    {/* Created Date */}
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-clox-mute">
                      {formatDateTime(job.createdAt)}
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          to={`/admin-jobs/${job.id}`}
                          className="clox-btn clox-btn-primary inline-flex px-3 py-1.5 text-xs font-semibold"
                        >
                          {t('adminJobs.view')}
                        </Link>
                        <Button
                          type="button"
                          variant="warn"
                          size="sm"
                          disabled={!job.canSoftDelete || softDelete.isPending}
                          title={
                            job.canSoftDelete
                              ? undefined
                              : t('adminJobs.softDeleteDisabled')
                          }
                          onClick={() => void onSoftDelete(job)}
                        >
                          {t('adminJobs.softDelete')}
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={!job.canHardDelete || hardDelete.isPending}
                          title={
                            job.canHardDelete
                              ? undefined
                              : t('adminJobs.hardDeleteDisabled')
                          }
                          onClick={() => void onHardDelete(job)}
                        >
                          {t('adminJobs.hardDelete')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          </div>

          {/* Mobile Stacked Cards for List Mode */}
          <div className="md:hidden">
            <CardCollection>
              {items.map((job) => {
                const jobTitle = job.title || t('adminJobs.untitledJob', { defaultValue: 'Shipment' });
                return (
                  <DataCard key={job.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          to={`/admin-jobs/${job.id}`}
                          className="font-medium text-clox-orange hover:underline"
                        >
                          {jobTitle}
                        </Link>
                        <div className="mt-1">
                          <RefCodeBadge code={job.refCode} fallbackId={job.id} />
                        </div>
                      </div>
                      <StatusPill tone={jobStatusTone(job.status)}>
                        {formatEnumLabel(job.status)}
                      </StatusPill>
                    </div>
                    <p className="mt-1 text-sm text-clox-mute">
                      {job.senderCompany.legalName}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {job.assignment ? (
                        <StatusPill tone={assignmentStatusTone(job.assignment.status)}>
                          {formatEnumLabel(job.assignment.status)}
                        </StatusPill>
                      ) : null}
                      {job.trip?.status ? (
                        <StatusPill tone={tripStatusTone(job.trip.status)}>
                          {t(`tripStatuses.${job.trip.status}`, {
                            defaultValue: formatEnumLabel(job.trip.status),
                          })}
                        </StatusPill>
                      ) : null}
                      {job.trip?.podAwaitingExit ? (
                        <StatusPill tone="info">
                          {t('adminJobs.podAwaitingExitPill')}
                        </StatusPill>
                      ) : null}
                    </div>
                    <p className="mt-2 text-xs text-clox-faint">
                      {estimateLabel(job.estimateIncGstCents, t('dash'))} ·{' '}
                      {formatDateTime(job.createdAt)}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Link
                        to={`/admin-jobs/${job.id}`}
                        className="clox-btn clox-btn-primary inline-flex px-3 py-1.5 text-xs font-semibold"
                      >
                        {t('adminJobs.view')}
                      </Link>
                      <Button
                        type="button"
                        variant="warn"
                        size="sm"
                        disabled={!job.canSoftDelete || softDelete.isPending}
                        title={
                          job.canSoftDelete ? undefined : t('adminJobs.softDeleteDisabled')
                        }
                        onClick={() => void onSoftDelete(job)}
                      >
                        {t('adminJobs.softDelete')}
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={!job.canHardDelete || hardDelete.isPending}
                        title={
                          job.canHardDelete ? undefined : t('adminJobs.hardDeleteDisabled')
                        }
                        onClick={() => void onHardDelete(job)}
                      >
                        {t('adminJobs.hardDelete')}
                      </Button>
                    </div>
                  </DataCard>
                );
              })}
            </CardCollection>
          </div>
        </div>
      )}

      {/* Pagination Controls */}
      {items.length > 0 ? (
        <PaginationBar
          page={page}
          totalPages={totalPages}
          onPageChange={(nextPage) => {
            const next = new URLSearchParams(searchParams);
            next.set('page', String(nextPage));
            setSearchParams(next);
          }}
        />
      ) : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin Job Detail Page (Redesigned View Page)
// ─────────────────────────────────────────────────────────────────────────────

export function AdminJobDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const confirm = useConfirm();
  const toast = useToast();
  const queryClient = useQueryClient();

  const detail = useQuery({
    queryKey: ['admin', 'jobs', id],
    queryFn: ({ signal }) => getAdminJob(id, { signal }),
    enabled: role === AdminRole.SUPER_ADMIN && Boolean(id),
  });

  const hardDelete = useMutation({
    mutationFn: () => hardDeleteAdminJob(id),
    onSuccess: async () => {
      toast.success(t('adminJobs.hardDeleteSuccess'));
      await queryClient.invalidateQueries({ queryKey: ['admin', 'jobs'] });
      window.location.href = '/admin-jobs';
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const softDelete = useMutation({
    mutationFn: () => softDeleteAdminJob(id),
    onSuccess: async () => {
      toast.success(t('adminJobs.softDeleteSuccess'));
      await queryClient.invalidateQueries({ queryKey: ['admin', 'jobs', id] });
      await detail.refetch();
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [downloadingDoc, setDownloadingDoc] = useState<string | null>(null);

  async function viewComplianceDoc(docId: string) {
    setOpeningDocId(docId);
    try {
      await openDocumentContent(docId);
    } catch (err) {
      toast.error(getErrorDetail(err));
    } finally {
      setOpeningDocId(null);
    }
  }

  async function downloadTripDoc(tripId: string, kind: TripDocumentKind) {
    const key = `${tripId}:${kind}`;
    setDownloadingDoc(key);
    try {
      const blob = await fetchTripDocumentBlob(tripId, kind);
      downloadBlob(blob, `CLOX-${kind}-${tripId.slice(0, 8)}.pdf`);
    } catch (err) {
      toast.error(getErrorDetail(err));
    } finally {
      setDownloadingDoc(null);
    }
  }

  async function downloadStopDoc(
    tripId: string,
    jobStopId: string,
    kind: TripStopDocumentKind,
  ) {
    const key = `${tripId}:${jobStopId}:${kind}`;
    setDownloadingDoc(key);
    try {
      const blob = await fetchTripStopDocumentBlob(tripId, jobStopId, kind);
      downloadBlob(blob, `CLOX-${kind}-${jobStopId.slice(0, 8)}.pdf`);
    } catch (err) {
      toast.error(getErrorDetail(err));
    } finally {
      setDownloadingDoc(null);
    }
  }

  const proposalRows = useMemo(() => detail.data?.proposals ?? [], [detail.data?.proposals]);
  const pricingProposalRows = useMemo(
    () => detail.data?.pricingBreakdown?.proposals ?? [],
    [detail.data?.pricingBreakdown?.proposals],
  );
  const paymentEventRows = useMemo(
    () => detail.data?.paymentEvents ?? [],
    [detail.data?.paymentEvents],
  );
  const proposalsSort = useTableSort(proposalRows, {
    carrier: (p) => p.carrierCompany.tradingName || p.carrierCompany.legalName,
    driver: (p) => p.driver?.user?.name || p.driver?.user?.email || '',
    status: (p) => p.status,
    amount: (p) => p.amountIncGstCents,
    eta: (p) => p.etaMinutes ?? null,
    createdAt: (p) => new Date(p.createdAt).getTime(),
  });
  const pricingSort = useTableSort(pricingProposalRows, {
    carrier: (p) => p.carrierName,
    bid: (p) => p.amountIncGstCents,
    split: (p) => p.carrierPercent,
    carrierNet: (p) => p.carrierNetIncGstCents,
    cloxRev: (p) => p.cloxTotalRevenueIncGstCents,
    senderTotal: (p) => p.totalSenderPayableIncGstCents,
  });
  const paymentsSort = useTableSort(paymentEventRows, {
    status: (e) => e.status,
    amount: (e) => e.amountIncGstCents,
    stripeRef: (e) => e.stripePaymentIntentId ?? '',
    createdAt: (e) => new Date(e.createdAt).getTime(),
  });

  if (role !== AdminRole.SUPER_ADMIN) return <Navigate to="/" replace />;
  if (detail.isLoading) return <LoadingBlock label={t('adminJobs.loadingDetail')} />;
  if (detail.isError || !detail.data) {
    return <Notice tone="error">{getErrorDetail(detail.error)}</Notice>;
  }

  const job = detail.data;
  const jobTitle = job.title || t('adminJobs.untitledJob', { defaultValue: 'Shipment' });
  const senderLabel =
    job.senderCompany.tradingName || job.senderCompany.legalName;
  const carrier = job.assignment?.carrierCompany ?? null;
  const carrierLabel = carrier
    ? carrier.tradingName || carrier.legalName
    : null;
  const acceptedGross = job.assignment?.proposal?.amountIncGstCents ?? null;
  const acceptedPricingRow =
    job.pricingBreakdown?.proposals.find((p) => p.status === 'ACCEPTED') ?? null;
  const effectiveGstPct =
    job.pricingBreakdown?.estimate.breakdown?.gstPercent ??
    job.pricingBreakdown?.gstPercent ??
    (acceptedPricingRow ? (acceptedPricingRow.amountGstCents > 0 ? 10 : 0) : 10);
  const financialHasGst = acceptedPricingRow
    ? acceptedPricingRow.amountGstCents > 0
    : job.pricingBreakdown?.estimate.gstCents != null
      ? job.pricingBreakdown.estimate.gstCents > 0
      : effectiveGstPct > 0;
  const requiredClassCode = job.minVehicleClass ?? job.pricingBreakdown?.minVehicleClass ?? null;
  const requiredClassLabel = requiredClassCode ? formatVehicleClassLabel(requiredClassCode) : null;
  const recommendedClassCode = job.recommendedVehicleClass ?? null;
  const assignedClassCode = job.assignment?.vehicle?.vehicleClass ?? null;
  const assignedClassLabel = assignedClassCode ? formatVehicleClassLabel(assignedClassCode) : null;
  const isLargerTruckAssigned = Boolean(
    requiredClassCode &&
      assignedClassCode &&
      requiredClassCode.toUpperCase() !== assignedClassCode.toUpperCase(),
  );
  const proposalCount = job.proposals?.length ?? 0;
  const carrierDg =
    job.assignment?.proposal?.dgDocument ??
    job.proposals.find((p) => p.status === 'ACCEPTED')?.dgDocument ??
    null;

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb Navigation */}
      <div>
        <Link
          to="/admin-jobs"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-clox-orange transition-colors hover:text-clox-orange-deep"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t('adminJobs.backToList')}
        </Link>
      </div>

      {/* Header Banner: Title, Badges, and Action Buttons */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {jobTitle}
            </h1>
            <StatusPill tone={jobStatusTone(job.status)}>
              {formatEnumLabel(job.status)}
            </StatusPill>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-clox-mute">
            <RefCodeBadge
              code={job.refCode}
              fallbackId={job.id}
              label={t('jobs.view.jobId', { defaultValue: 'Job ID' })}
              size="sm"
            />
            <span className="rounded bg-clox-surface-alt px-2.5 py-1 font-semibold text-clox-ink">
              {formatEnumLabel(job.pricingModel)}
            </span>
            {requiredClassLabel ? (
              <span className="inline-flex items-center gap-1.5 rounded bg-clox-surface-alt px-2.5 py-1 text-clox-ink">
                <span>
                  <span className="text-clox-mute">
                    {t('adminJobs.minTruckNeeded', { defaultValue: 'Min. truck needed' })}:
                  </span>{' '}
                  <span className="font-semibold">{requiredClassLabel}</span>
                </span>
                <InfoHint
                  label="Minimum truck needed info"
                  text={t('adminJobs.minTruckNeededHint', {
                    defaultValue:
                      'Smallest truck size required for this load based on weight and dimensions. Carriers can also fulfil the job using a larger truck.',
                  })}
                />
              </span>
            ) : null}
            {recommendedClassCode &&
            requiredClassCode &&
            recommendedClassCode.toUpperCase() !== requiredClassCode.toUpperCase() ? (
              <span className="rounded bg-clox-surface-alt px-2.5 py-1 text-clox-mute">
                {t('adminJobs.cargoRecommendedTruck', {
                  defaultValue: 'Cargo suggested: {{cls}}',
                  cls: formatVehicleClassLabel(recommendedClassCode),
                })}
              </span>
            ) : null}
            {isLargerTruckAssigned && assignedClassLabel ? (
              <span className="inline-flex items-center gap-1.5 rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                <span>
                  <span className="opacity-80">
                    {t('adminJobs.assignedTruckBadge', { defaultValue: 'Assigned truck' })}:
                  </span>{' '}
                  <span className="font-semibold">{assignedClassLabel}</span>
                </span>
                <InfoHint
                  label="Assigned truck info"
                  text={t('adminJobs.assignedTruckUpgradedHint', {
                    defaultValue:
                      'This carrier assigned a {{assigned}} to cover a {{required}} job. Larger trucks can safely carry smaller loads at the carrier’s quoted bid.',
                    assigned: assignedClassLabel,
                    required: requiredClassLabel ?? '',
                  })}
                />
              </span>
            ) : null}
            <span className="flex items-center gap-1 text-clox-faint">
              <Calendar className="h-3.5 w-3.5" />
              {t('adminJobs.colCreated')}: {formatDateTime(job.createdAt)}
            </span>
          </div>
        </div>

        {/* Administrative Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="warn"
            disabled={!job.canSoftDelete || softDelete.isPending}
            title={job.canSoftDelete ? undefined : t('adminJobs.softDeleteDisabled')}
            onClick={() => {
              void (async () => {
                if (!job.canSoftDelete) {
                  toast.warn(t('adminJobs.softDeleteDisabled'));
                  return;
                }
                const ok = await confirm({
                  title: t('adminJobs.softDeleteTitle'),
                  description: t('adminJobs.softDeleteBody'),
                  confirmLabel: t('adminJobs.softDeleteConfirm'),
                  tone: 'destructive',
                });
                if (ok) softDelete.mutate();
              })();
            }}
          >
            {t('adminJobs.softDelete')}
          </Button>

          <Button
            type="button"
            variant="destructive"
            disabled={!job.canHardDelete || hardDelete.isPending}
            title={job.canHardDelete ? undefined : t('adminJobs.hardDeleteDisabled')}
            onClick={() => {
              void (async () => {
                if (!job.canHardDelete) {
                  toast.warn(t('adminJobs.hardDeleteDisabled'));
                  return;
                }
                const ok = await confirm({
                  title: t('adminJobs.hardDeleteTitle'),
                  description: t('adminJobs.hardDeleteBody'),
                  confirmLabel: t('adminJobs.hardDeleteConfirm'),
                  tone: 'destructive',
                });
                if (ok) hardDelete.mutate();
              })();
            }}
          >
            {t('adminJobs.hardDelete')}
          </Button>
        </div>
      </div>

      {/* POD Awaiting Exit Warning Alert Callout */}
      {job.trip?.podAwaitingExit ? (
        <div className="flex items-start gap-3 rounded-clox-md border border-amber-300 bg-amber-50/80 p-4 text-amber-900 shadow-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold">{t('adminJobs.podAwaitingExitPill')}</p>
            <p className="text-amber-800">{t('adminJobs.podAwaitingExitHint')}</p>
          </div>
        </div>
      ) : null}

      {/* 4 Primary Operational Metric & Entity Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* 1. Financial Overview */}
        <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-clox-mute">
            <DollarSign className="h-4 w-4 text-clox-orange" />
            {t('adminJobs.financials')}
          </div>
          <div className="mt-3">
            <div className="font-display text-2xl font-bold text-clox-ink">
              {acceptedGross != null
                ? estimateLabel(acceptedGross, t('dash'))
                : estimateLabel(job.estimateIncGstCents, t('dash'))}
            </div>
            <p className="mt-1 text-xs text-clox-mute">
              {acceptedGross != null
                ? financialHasGst
                  ? t('adminJobs.acceptedFare', { defaultValue: 'Accepted freight fare (inc GST)' })
                  : t('adminJobs.acceptedFareNoGst', {
                      defaultValue: 'Accepted freight fare (no GST)',
                    })
                : financialHasGst
                  ? t('adminJobs.senderEstimate', { defaultValue: 'Sender estimate (inc GST)' })
                  : t('adminJobs.senderEstimateNoGst', {
                      defaultValue: 'Sender estimate (no GST)',
                    })}
              {' · '}
              {formatEnumLabel(job.pricingModel)} ·{' '}
              {proposalCount === 1
                ? t('adminJobs.bidCountOne', { defaultValue: '1 bid' })
                : t('adminJobs.bidCountMany', {
                    count: proposalCount,
                    defaultValue: '{{count}} bids',
                  })}
            </p>
            {acceptedPricingRow &&
            acceptedPricingRow.senderFeeIncGstCents > 0 &&
            acceptedPricingRow.senderFeeMode === 'EXCLUSIVE' ? (
              <p className="mt-1 text-[11px] font-medium text-clox-ink">
                {t('adminJobs.senderTotalWithFee', {
                  total: formatDollars(acceptedPricingRow.totalSenderPayableIncGstCents),
                  pct: acceptedPricingRow.senderFeePercent,
                  defaultValue: 'Sender total: {{total}} (incl. {{pct}}% fee)',
                })}
              </p>
            ) : null}
          </div>
        </div>

        {/* 2. Sender Details */}
        <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-clox-mute">
            <Building2 className="h-4 w-4 text-clox-orange" />
            {t('adminJobs.senderDetails')}
          </div>
          <div className="mt-3 space-y-1">
            <PartyLink to={customerHref(job.senderCompany.id)} className="max-w-full">
              {senderLabel}
            </PartyLink>
            {job.senderCompany.email ? (
              <PartyLink
                to={customerHref(job.senderCompany.id)}
                className="text-xs font-medium text-clox-mute"
              >
                {job.senderCompany.email}
              </PartyLink>
            ) : (
              <p className="truncate text-xs text-clox-mute">{t('dash')}</p>
            )}
            <div className="pt-1">
              <span className="rounded bg-clox-surface-alt px-2 py-0.5 text-[11px] font-medium text-clox-mute">
                {formatEnumLabel(job.senderCompany.type)}
                {job.senderCompany.status ? ` · ${formatEnumLabel(job.senderCompany.status)}` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* 3. Carrier Assignment */}
        <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-clox-mute">
            <Truck className="h-4 w-4 text-clox-orange" />
            {t('adminJobs.carrierAssignment')}
          </div>
          <div className="mt-3 space-y-1.5">
            {job.assignment && carrier ? (
              <>
                <div className="flex items-center justify-between gap-1">
                  <PartyLink to={customerHref(carrier.id)} className="min-w-0 max-w-[70%]">
                    {carrierLabel || t('adminJobs.colAssignment')}
                  </PartyLink>
                  <StatusPill tone={assignmentStatusTone(job.assignment.status)}>
                    {formatEnumLabel(job.assignment.status)}
                  </StatusPill>
                </div>
                {carrier.email ? (
                  <PartyLink
                    to={customerHref(carrier.id)}
                    className="text-xs font-medium text-clox-mute"
                  >
                    {carrier.email}
                  </PartyLink>
                ) : null}
                {job.assignment.vehicle ? (
                  <div className="space-y-1 text-xs text-clox-mute">
                    <p>
                      {t('adminJobs.assignedTruckLabel', { defaultValue: 'Assigned truck' })}:{' '}
                      <PartyLink
                        to={customerHref(carrier.id, {
                          tab: 'vehicles',
                          vehicleId: job.assignment.vehicle.id,
                        })}
                        className="text-xs font-medium"
                      >
                        {job.assignment.vehicle.registration ||
                          job.assignment.vehicle.label ||
                          job.assignment.vehicle.id.slice(0, 8)}
                      </PartyLink>
                      {assignedClassLabel ? ` · ${assignedClassLabel}` : ''}
                    </p>
                    {isLargerTruckAssigned && requiredClassLabel && assignedClassLabel ? (
                      <p className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
                        <span>
                          {t('adminJobs.coversRequiredTruckNote', {
                            required: requiredClassLabel,
                            defaultValue: 'Larger truck covering {{required}} job',
                          })}
                        </span>
                        <InfoHint
                          label="Why assigned truck differs from requested class"
                          text={t('adminJobs.assignedTruckUpgradedHint', {
                            defaultValue:
                              'This carrier assigned a {{assigned}} to cover a {{required}} job. Larger trucks can safely carry smaller loads at the carrier’s quoted bid.',
                            assigned: assignedClassLabel,
                            required: requiredClassLabel,
                          })}
                        />
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {job.assignment.driver ? (
                  <p className="text-xs text-clox-mute">
                    {t('adminJobs.driver')}:{' '}
                    <PartyLink
                      to={customerHref(carrier.id, {
                        tab: 'drivers',
                        driverId: job.assignment.driver.id,
                      })}
                      className="text-xs font-medium"
                    >
                      {job.assignment.driver.user?.name ||
                        job.assignment.driver.user?.email ||
                        job.assignment.driver.id.slice(0, 8)}
                    </PartyLink>
                    {job.assignment.driver.user?.email &&
                    job.assignment.driver.user?.name
                      ? ` · ${job.assignment.driver.user.email}`
                      : ''}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-xs text-clox-faint italic">
                {t('adminJobs.noCarrierAssigned')}
              </p>
            )}
          </div>
        </div>

        {/* 4. Trip Status */}
        <div className="rounded-clox-md border border-clox-border bg-clox-surface p-5 shadow-clox-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-clox-mute">
            <ShieldCheck className="h-4 w-4 text-clox-orange" />
            {t('adminJobs.tripDetails')}
          </div>
          <div className="mt-3 space-y-1.5">
            {job.trip ? (
              <>
                <div className="flex items-center gap-1.5">
                  <StatusPill tone={tripStatusTone(job.trip.status)}>
                    {t(`tripStatuses.${job.trip.status}`, {
                      defaultValue: formatEnumLabel(job.trip.status),
                    })}
                  </StatusPill>
                </div>
                {job.trip.startedAt ? (
                  <p className="text-xs text-clox-mute">
                    {t('adminJobs.tripStartedLabel', { defaultValue: 'Started' })}:{' '}
                    {formatDateTime(job.trip.startedAt)}
                  </p>
                ) : null}
                {job.trip.completedAt ? (
                  <p className="text-xs text-clox-mute">
                    {t('adminJobs.tripCompletedLabel', { defaultValue: 'Completed' })}:{' '}
                    {formatDateTime(job.trip.completedAt)}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-xs text-clox-faint italic">
                {job.assignment
                  ? t('adminJobs.tripAwaitingDriverStart', {
                      defaultValue: 'Not started yet — awaiting driver',
                    })
                  : t('adminJobs.tripAwaitingAssignment', {
                      defaultValue: 'Awaiting carrier assignment',
                    })}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Route & Itinerary Stops */}
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-clox-ink">
            {t('adminJobs.routeStops')}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-clox-mute">
            {job.routeDistanceKm != null ? (
              <span className="rounded bg-clox-surface-alt px-2.5 py-0.5 font-medium text-clox-ink">
                {Math.round(job.routeDistanceKm * 10) / 10} km
              </span>
            ) : null}
            {job.routeDurationMinutes != null ? (
              <span className="rounded bg-clox-surface-alt px-2.5 py-0.5 font-medium text-clox-ink">
                ~{formatDurationMinutes(job.routeDurationMinutes)}
              </span>
            ) : null}
            {(job.stops ?? []).length > 0 ? (
              <span className="rounded bg-clox-surface-alt px-2.5 py-0.5">
                {job.stops.length}{' '}
                {job.stops.length === 1
                  ? t('adminJobs.stopSingular', { defaultValue: 'stop' })
                  : t('adminJobs.stops').toLowerCase()}
              </span>
            ) : null}
          </div>
        </div>
        <div className="mt-4 space-y-3">
          {(job.stops ?? []).length === 0 ? (
            <p className="text-sm text-clox-faint">{t('dash')}</p>
          ) : (
            job.stops.map((stop, idx) => {
              const isPickup = stop.stopType === 'PICKUP';
              return (
                <div
                  key={stop.id}
                  className="relative flex items-start gap-4 rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/40 p-4 transition hover:bg-clox-surface-alt/80"
                >
                  {/* Sequence Marker Circle */}
                  <div
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-sm',
                      isPickup ? 'bg-clox-navy-ink' : 'bg-clox-orange',
                    )}
                  >
                    {formatStopNumber(stop.sequence, idx)}
                  </div>

                  <div className="flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider',
                          isPickup
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-800',
                        )}
                      >
                        {formatStopTypeLabel(stop.stopType)}
                      </span>
                      <span className="font-medium text-clox-ink">
                        {stop.suburb ? `${stop.suburb}, ` : ''}{stop.state || ''} {stop.postcode || ''}
                      </span>
                    </div>

                    {stop.addressLine ? (
                      <p className="text-xs text-clox-mute">{stop.addressLine}</p>
                    ) : null}

                    {/* Receiver Contact Details (for drop-offs) */}
                    {(stop.receiverName || stop.receiverEmail) ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 pt-1 text-xs text-clox-mute">
                        <span className="font-medium text-clox-faint">
                          {t('adminJobs.receiverContactLabel', { defaultValue: 'Receiver:' })}
                        </span>
                        {stop.receiverName ? (
                          <span className="flex items-center gap-1 font-medium text-clox-ink">
                            <User className="h-3 w-3 text-clox-faint" />
                            {stop.receiverName}
                          </span>
                        ) : null}
                        {stop.receiverEmail ? (
                          <span>{stop.receiverEmail}</span>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Pickup Site / Warehouse Contact Details (for pickups) */}
                    {(stop.pickupContactName || stop.pickupContactEmail || stop.pickupContactPhone) ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 pt-1 text-xs text-clox-mute">
                        <span className="font-medium text-clox-faint">
                          {t('adminJobs.pickupContactLabel', { defaultValue: 'Pickup contact:' })}
                        </span>
                        {stop.pickupContactName ? (
                          <span className="flex items-center gap-1 font-medium text-clox-ink">
                            <User className="h-3 w-3 text-clox-faint" />
                            {stop.pickupContactName}
                          </span>
                        ) : null}
                        {stop.pickupContactEmail ? (
                          <span>{stop.pickupContactEmail}</span>
                        ) : null}
                        {stop.pickupContactPhone ? (
                          <span>{stop.pickupContactPhone}</span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Job requirements + completion / POD documents */}
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-clox-orange" />
          <h2 className="font-display text-lg font-bold text-clox-ink">
            {t('adminJobs.documentsTitle', { defaultValue: 'Documents & POD' })}
          </h2>
        </div>
        <p className="mt-1 text-xs text-clox-mute">
          {t('adminJobs.documentsHint', {
            defaultValue:
              'Job requirements, DG packs, and trip completion PDFs (POD / tax invoice / run sheet).',
          })}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          {requiredClassLabel ? (
            <span className="rounded bg-clox-surface-alt px-2.5 py-1 text-clox-ink">
              <span className="text-clox-mute">
                {t('adminJobs.minTruckNeeded', { defaultValue: 'Min. truck needed' })}:
              </span>{' '}
              <span className="font-semibold">{requiredClassLabel}</span>
            </span>
          ) : null}
          {job.requiresDg ? (
            <StatusPill tone="warn">
              {t('adminJobs.tagDg', { defaultValue: 'Dangerous Goods (DG)' })}
            </StatusPill>
          ) : null}
          {job.requiresReefer ? (
            <StatusPill tone="info">
              {t('adminJobs.tagReefer', { defaultValue: 'Refrigerated' })}
            </StatusPill>
          ) : null}
          {job.requiresOversize ? (
            <StatusPill tone="info">
              {t('adminJobs.tagOversize', { defaultValue: 'Oversize' })}
            </StatusPill>
          ) : null}
          {job.deadWeightKg != null ? (
            <span className="rounded bg-clox-surface-alt px-2.5 py-1 text-clox-mute">
              {t('adminJobs.actualWeightLabel', { defaultValue: 'Actual weight' })}:{' '}
              <strong className="font-semibold text-clox-ink">
                {job.deadWeightKg.toLocaleString()} kg
              </strong>
            </span>
          ) : null}
          {job.chargeableWeightKg != null ? (
            <span className="inline-flex items-center gap-1 rounded bg-clox-surface-alt px-2.5 py-1 text-clox-mute">
              <span>
                {t('adminJobs.chargeableWeightLabel', { defaultValue: 'Chargeable weight' })}:{' '}
                <strong className="font-semibold text-clox-ink">
                  {job.chargeableWeightKg.toLocaleString()} kg
                </strong>
              </span>
              <InfoHint
                label="Chargeable weight explanation"
                text={t('jobs.view.chargeableHint', {
                  defaultValue:
                    'The greater of actual dead weight or volumetric (cubic) weight. Determines the minimum vehicle class required.',
                })}
              />
            </span>
          ) : null}
          {job.lengthCm != null && job.widthCm != null && job.heightCm != null ? (
            <span className="rounded bg-clox-surface-alt px-2.5 py-1 text-clox-mute">
              {t('adminJobs.dimensionsLabel', { defaultValue: 'Dimensions' })}:{' '}
              <strong className="font-semibold text-clox-ink">
                {job.lengthCm} × {job.widthCm} × {job.heightCm} cm
              </strong>
            </span>
          ) : null}
        </div>

        <div className="mt-4 space-y-2">
          {job.dgDocument ? (
            <DocRow
              label={t('adminJobs.senderDgDoc', {
                defaultValue: 'Sender DG declaration / SDS',
              })}
              doc={job.dgDocument}
              onView={(docId) => void viewComplianceDoc(docId)}
              viewing={openingDocId === job.dgDocument.id}
            />
          ) : job.requiresDg ? (
            <p className="text-xs text-clox-faint italic">
              {t('adminJobs.senderDgMissing', {
                defaultValue: 'DG required — no sender DG document on file.',
              })}
            </p>
          ) : null}
          {carrierDg ? (
            <DocRow
              label={t('adminJobs.carrierDgDoc', {
                defaultValue: 'Carrier DG licence (accepted bid)',
              })}
              doc={carrierDg}
              onView={(docId) => void viewComplianceDoc(docId)}
              viewing={openingDocId === carrierDg.id}
            />
          ) : null}
        </div>

        {job.trip ? (
          <div className="mt-5 space-y-3 border-t border-clox-border-soft pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-clox-mute">
              {t('adminJobs.completionDocs', { defaultValue: 'Trip completion documents' })}
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  {
                    kind: 'pod' as const,
                    ready: Boolean(job.trip.podStorageKey),
                    label: t('adminJobs.docProofOfDelivery', {
                      defaultValue: 'Proof of Delivery (POD)',
                    }),
                  },
                  {
                    kind: 'tax-invoice' as const,
                    ready: Boolean(job.trip.taxInvoiceStorageKey),
                    label: t('adminJobs.docTaxInvoice', { defaultValue: 'Tax Invoice PDF' }),
                  },
                  {
                    kind: 'run-sheet' as const,
                    ready: Boolean(job.trip.runSheetStorageKey),
                    label: t('adminJobs.docRunSheet', { defaultValue: 'Driver Run Sheet' }),
                  },
                  {
                    kind: 'ewd' as const,
                    ready: Boolean(job.trip.ewdStorageKey),
                    label: t('adminJobs.docFatigueLog', {
                      defaultValue: 'Driver Fatigue Log (EWD)',
                    }),
                  },
                ] as const
              ).map((doc) => (
                <Button
                  key={doc.kind}
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!doc.ready || downloadingDoc === `${job.trip!.id}:${doc.kind}`}
                  title={
                    doc.ready
                      ? undefined
                      : t('adminJobs.docUnavailableTooltip', {
                          defaultValue: 'Generated automatically once the trip completes',
                        })
                  }
                  onClick={() => void downloadTripDoc(job.trip!.id, doc.kind)}
                >
                  {doc.label}
                </Button>
              ))}
            </div>

            {(job.trip.dropoffs ?? []).length > 0 ? (
              <div className="space-y-2">
                {job.trip.dropoffs!.map((drop) => (
                  <div
                    key={drop.jobStopId}
                    className="rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/30 px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-clox-ink">
                        Stop {formatStopNumber(drop.sequence)} · Drop-off
                        {drop.suburb ? ` · ${drop.suburb}` : ''}
                      </span>
                      <StatusPill tone={drop.podStatus === 'FINALIZED' ? 'ok' : 'warn'}>
                        {formatEnumLabel(drop.podStatus)}
                      </StatusPill>
                      {drop.signerName ? (
                        <span className="text-clox-mute">Signer: {drop.signerName}</span>
                      ) : null}
                      {drop.podFinalizedAt ? (
                        <span className="text-clox-mute">
                          {formatDateTime(drop.podFinalizedAt)}
                        </span>
                      ) : null}
                      <span className="text-clox-mute">
                        Photos: {drop.goodsPhotoCount}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={
                          !drop.hasPodPackage ||
                          downloadingDoc ===
                            `${job.trip!.id}:${drop.jobStopId}:pod-package`
                        }
                        onClick={() =>
                          void downloadStopDoc(job.trip!.id, drop.jobStopId, 'pod-package')
                        }
                      >
                        {t('adminJobs.downloadPodPackage', {
                          defaultValue: 'POD package',
                        })}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={
                          !drop.hasSignaturePdf ||
                          downloadingDoc ===
                            `${job.trip!.id}:${drop.jobStopId}:signature-pdf`
                        }
                        onClick={() =>
                          void downloadStopDoc(
                            job.trip!.id,
                            drop.jobStopId,
                            'signature-pdf',
                          )
                        }
                      >
                        {t('adminJobs.downloadSignaturePdf', {
                          defaultValue: 'Signature PDF',
                        })}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-clox-faint italic">
                {t('adminJobs.noPodYet', {
                  defaultValue: 'No drop-off POD progress yet.',
                })}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-4 text-xs text-clox-faint italic">
            {t('adminJobs.noTripYet', {
              defaultValue: 'Trip not started — completion documents unavailable.',
            })}
          </p>
        )}
      </div>

      {/* Carrier Proposals Table (fallback only when Pricing & Bid Breakdown is unavailable) */}
      {!job.pricingBreakdown ? (
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('adminJobs.proposals')}
            </h2>
            <p className="mt-0.5 text-xs text-clox-mute">
              {t('adminJobs.proposalsSubtitle', {
                defaultValue: 'All quotes submitted by verified carriers for this job.',
              })}
            </p>
          </div>
          <span className="rounded bg-clox-surface-alt px-2.5 py-0.5 text-xs font-medium text-clox-mute">
            {proposalCount === 1
              ? t('adminJobs.bidCountOne', { defaultValue: '1 bid' })
              : t('adminJobs.bidCountMany', {
                  count: proposalCount,
                  defaultValue: '{{count}} bids',
                })}
          </span>
        </div>

        {(job.proposals ?? []).length === 0 ? (
          <p className="mt-4 text-sm text-clox-faint italic">
            {t('adminJobs.noProposals')}
          </p>
        ) : (
          <div className="mt-4">
            <DataTable
              minWidthClassName="min-w-[44rem]"
              headers={[
                t('adminJobs.pbColCarrier', { defaultValue: 'Carrier' }),
                t('adminJobs.colDriverAndTruck', { defaultValue: 'Driver & Truck' }),
                t('adminJobs.colStatus'),
                t('adminJobs.amount'),
                t('adminJobs.eta'),
                t('adminJobs.colCreated'),
              ]}
              headerClassNames={[
                undefined,
                undefined,
                undefined,
                'text-right',
                'text-right',
                undefined,
              ]}
              sortKeys={['carrier', 'driver', 'status', 'amount', 'eta', 'createdAt']}
              sort={proposalsSort}
            >
              {proposalsSort.sortedRows.map((proposal) => {
                const propVehClass = proposal.vehicle?.vehicleClass
                  ? formatVehicleClassLabel(proposal.vehicle.vehicleClass)
                  : null;
                const propUpgraded = Boolean(
                  requiredClassCode &&
                    proposal.vehicle?.vehicleClass &&
                    proposal.vehicle.vehicleClass.toUpperCase() !== requiredClassCode.toUpperCase(),
                );
                return (
                  <tr key={proposal.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/50">
                    <td className="px-4 py-2.5 font-medium text-clox-ink">
                      <PartyLink to={customerHref(proposal.carrierCompany.id)}>
                        {proposal.carrierCompany.tradingName ||
                          proposal.carrierCompany.legalName}
                      </PartyLink>
                      {proposal.carrierCompany.email ? (
                        <div className="mt-0.5 text-[11px] font-normal text-clox-mute">
                          {proposal.carrierCompany.email}
                        </div>
                      ) : null}
                      {proposal.dgDocument ? (
                        <button
                          type="button"
                          className="mt-1 text-[11px] font-semibold text-clox-orange underline-offset-2 hover:underline"
                          onClick={() => void viewComplianceDoc(proposal.dgDocument!.id)}
                        >
                          {t('adminJobs.viewDgLicence', { defaultValue: 'View DG licence' })}
                        </button>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-clox-mute">
                      {proposal.driver ? (
                        <PartyLink
                          to={customerHref(proposal.carrierCompany.id, {
                            tab: 'drivers',
                            driverId: proposal.driver.id,
                          })}
                          className="text-xs font-medium"
                        >
                          {proposal.driver.user?.name ||
                            proposal.driver.user?.email ||
                            proposal.driver.id.slice(0, 8)}
                        </PartyLink>
                      ) : (
                        t('dash')
                      )}
                      {proposal.vehicle ? (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          <PartyLink
                            to={customerHref(proposal.carrierCompany.id, {
                              tab: 'vehicles',
                              vehicleId: proposal.vehicle.id,
                            })}
                            className="text-[11px] font-medium text-clox-mute"
                          >
                            {proposal.vehicle.registration ||
                              proposal.vehicle.label ||
                              'Truck'}
                          </PartyLink>
                          {propVehClass ? (
                            <span className="text-[11px] text-clox-mute">· {propVehClass}</span>
                          ) : null}
                          {propUpgraded ? (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
                              {t('adminJobs.largerTruckTag', { defaultValue: 'Larger truck' })}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusPill tone={proposalStatusTone(proposal.status)}>
                        {formatEnumLabel(proposal.status)}
                      </StatusPill>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-clox-ink">
                      <Money cents={proposal.amountIncGstCents} />
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-clox-mute">
                      {proposal.etaMinutes ? formatDurationMinutes(proposal.etaMinutes) : t('dash')}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-clox-mute">
                      {formatDateTime(proposal.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          </div>
        )}
      </div>
      ) : null}

      {/* Pricing & Bid Waterfall Audit (Super Admin) */}
      {job.pricingBreakdown ? (
        <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-clox-ink">
                {t('adminJobs.pricingBreakdownTitle', {
                  defaultValue: 'Pricing & Bid Breakdown',
                })}
              </h2>
              <p className="mt-0.5 text-xs text-clox-mute">
                {formatEnumLabel(job.pricingBreakdown.pricingModel)}
                {job.pricingBreakdown.minVehicleClass
                  ? ` · ${t('adminJobs.pricedForTruck', {
                      cls: formatVehicleClassLabel(job.pricingBreakdown.minVehicleClass),
                      defaultValue: 'Priced for {{cls}} (min. required)',
                    })}`
                  : ''}
                {job.pricingBreakdown.distanceKm != null
                  ? ` · ${Math.round(job.pricingBreakdown.distanceKm * 10) / 10} km`
                  : ''}
                {job.pricingBreakdown.billableHours != null
                  ? ` · ${job.pricingBreakdown.billableHours} billable hrs`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-clox-surface-alt px-2.5 py-0.5 text-xs font-medium text-clox-mute">
                {proposalCount === 1
                  ? t('adminJobs.bidCountOne', { defaultValue: '1 bid' })
                  : t('adminJobs.bidCountMany', {
                      count: proposalCount,
                      defaultValue: '{{count}} bids',
                    })}
              </span>
              <span className="rounded-full bg-clox-surface-alt px-2.5 py-0.5 font-mono text-xs text-clox-mute">
                {t('adminJobs.nationalCarrierShare', {
                  percent: job.pricingBreakdown.nationalCarrierPercent,
                  defaultValue: `National carrier share: ${job.pricingBreakdown.nationalCarrierPercent}%`,
                })}
              </span>
            </div>
          </div>

          {(() => {
            const pb = job.pricingBreakdown;
            const pbGstPct =
              pb.estimate.breakdown?.gstPercent ??
              pb.gstPercent ??
              (pb.estimate.gstCents === 0 && pb.estimate.exGstCents === pb.estimate.incGstCents ? 0 : 10);
            const pbHasGst = pbGstPct > 0;
            const estHasGst =
              pb.estimate.gstCents != null
                ? pb.estimate.gstCents > 0
                : pbHasGst;
            const floorHasGst =
              pb.rateFloor.exGstCents != null && pb.rateFloor.incGstCents != null
                ? pb.rateFloor.incGstCents > pb.rateFloor.exGstCents
                : pbHasGst;
            return (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-clox-sm border border-clox-border bg-clox-surface-alt/50 p-3">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-clox-mute">
                      {t('adminJobs.pbSenderEstimate', { defaultValue: 'Sender Estimate' })}
                    </p>
                    <InfoHint
                      label="Sender estimate info"
                      text={t('adminJobs.pbSenderEstimateHint', {
                        defaultValue:
                          'Indicative market freight estimate shown to the sender before bidding. Excludes any exclusive sender service fee charged at checkout.',
                      })}
                    />
                  </div>
                  <p className="mt-1 font-mono text-base font-bold text-clox-ink">
                    {pb.estimate.incGstCents != null
                      ? estHasGst
                        ? `${formatDollars(pb.estimate.incGstCents)} inc GST`
                        : `${formatDollars(pb.estimate.incGstCents)} (no GST)`
                      : t('dash')}
                  </p>
                  {pb.estimate.exGstCents != null ? (
                    <p className="mt-0.5 font-mono text-xs text-clox-mute">
                      {estHasGst
                        ? `Base ${formatDollars(pb.estimate.exGstCents)} ex GST + ${formatDollars(pb.estimate.gstCents ?? 0)} GST (${pbGstPct}%)`
                        : t('adminJobs.noGstAppliedShort', { defaultValue: 'No GST (0%)' })}
                    </p>
                  ) : null}
                </div>

                <div className="rounded-clox-sm border border-clox-border bg-clox-surface-alt/50 p-3">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-clox-mute">
                      {t('adminJobs.pbRateFloor', { defaultValue: 'Hard Rate Floor' })}
                    </p>
                    <InfoHint
                      label="Hard rate floor info"
                      text={t('adminJobs.pbRateFloorHint', {
                        defaultValue:
                          'Minimum legal / cost-recovery freight rate for this route and vehicle class. Carrier bids cannot go below this floor.',
                      })}
                    />
                  </div>
                  <p className="mt-1 font-mono text-base font-bold text-clox-ink">
                    {pb.rateFloor.incGstCents != null
                      ? floorHasGst
                        ? `${formatDollars(pb.rateFloor.incGstCents)} inc GST`
                        : `${formatDollars(pb.rateFloor.incGstCents)} (no GST)`
                      : t('dash')}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-clox-mute">
                    {floorHasGst
                      ? pb.rateFloor.exGstCents != null
                        ? `${formatDollars(pb.rateFloor.exGstCents)} ex GST`
                        : t('dash')
                      : t('adminJobs.noGstAppliedShort', { defaultValue: 'No GST (0%)' })}
                    {pb.rateFloor.versionLabel ? ` · ${pb.rateFloor.versionLabel}` : ''}
                  </p>
                </div>

                <div className="rounded-clox-sm border border-clox-border bg-clox-surface-alt/50 p-3">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-clox-mute">
                      {t('adminJobs.pbSenderFeePolicy', { defaultValue: 'Sender Fee Policy' })}
                    </p>
                    <InfoHint
                      label="Sender fee policy info"
                      text={t('adminJobs.pbSenderFeePolicyHint', {
                        defaultValue:
                          'Platform service fee applied to the sender at bid acceptance. EXCLUSIVE adds the % on top of the accepted freight bid; INCLUSIVE absorbs it within the bid total.',
                      })}
                    />
                  </div>
                  <p className="mt-1 text-base font-bold text-clox-ink">
                    {pb.senderFee.feePercent > 0
                      ? pb.senderFee.mode === 'EXCLUSIVE'
                        ? t('adminJobs.senderFeeExclusiveSummary', {
                            pct: pb.senderFee.feePercent,
                            defaultValue: '{{pct}}% added on top',
                          })
                        : pb.senderFee.mode === 'INCLUSIVE'
                          ? t('adminJobs.senderFeeInclusiveSummary', {
                              pct: pb.senderFee.feePercent,
                              defaultValue: '{{pct}}% included in bid',
                            })
                          : `${formatEnumLabel(pb.senderFee.mode)} · ${pb.senderFee.feePercent}%`
                      : t('adminJobs.senderFeeNoneSummary', {
                          defaultValue: 'No sender fee (0%)',
                        })}
                  </p>
                  <p className="mt-0.5 text-xs text-clox-mute">
                    {pb.senderFee.isOverride
                      ? t('adminJobs.pbSenderFeeOverride', { defaultValue: 'Company-specific override active' })
                      : t('adminJobs.pbSenderFeeNational', { defaultValue: 'Platform national default' })}
                  </p>
                </div>
              </div>
            );
          })()}

          {job.pricingBreakdown.estimate.breakdown ? (
            <EstimateBreakdownPanel
              breakdown={job.pricingBreakdown.estimate.breakdown}
              storedEstimateIncGstCents={job.pricingBreakdown.estimate.incGstCents}
              rateFloorBreakdown={job.pricingBreakdown.rateFloor.breakdown}
            />
          ) : null}

          {job.pricingBreakdown.rateFloor.breakdown ? (
            <details className="mt-3 rounded-clox-sm border border-clox-border-soft bg-clox-surface-alt/30 px-3 py-2 text-xs">
              <summary className="cursor-pointer font-semibold text-clox-ink">
                {t('adminJobs.pbFloorFormulaDetails', {
                  defaultValue: 'View rate floor calculation details',
                })}
              </summary>
              <RateFloorDetailsPanel breakdown={job.pricingBreakdown.rateFloor.breakdown} />
            </details>
          ) : null}

          {pricingSort.sortedRows.length === 0 ? (
            <p className="mt-4 text-sm text-clox-faint italic">
              {t('adminJobs.noProposals')}
            </p>
          ) : (
            <div className="mt-4">
              <DataTable
                minWidthClassName="min-w-[54rem]"
                headers={[
                  t('adminJobs.pbColCarrierAndCrew', { defaultValue: 'Carrier & Bid Details' }),
                  <span key="bid" className="inline-flex items-center gap-1">
                    {t('adminJobs.pbColGrossBid', { defaultValue: 'Freight Bid' })}
                    <InfoHint
                      label="Freight bid info"
                      text={t('adminJobs.pbColGrossBidHint', {
                        defaultValue:
                          'Quoted freight fare before any exclusive sender service fee. Under the AU Principal model, CLOX charges platform GST on this fare when CLOX is GST-registered.',
                      })}
                    />
                  </span>,
                  <span key="split" className="inline-flex items-center gap-1">
                    {t('adminJobs.pbColSplit', { defaultValue: 'Split' })}
                    <InfoHint
                      label="Revenue split info"
                      text={t('adminJobs.pbColSplitHint', {
                        defaultValue:
                          'Carrier % / CLOX % revenue share locked when the bid was submitted (national default or carrier-specific override).',
                      })}
                    />
                  </span>,
                  <span key="carrierNet" className="inline-flex items-center gap-1">
                    {t('adminJobs.pbColCarrierNet', { defaultValue: 'Carrier Payout' })}
                    <InfoHint
                      label="Carrier payout info"
                      text={t('adminJobs.pbColCarrierNetHint', {
                        defaultValue:
                          'Net amount paid to the carrier after delivery. GST-registered carriers receive ex-GST + GST on an RCTI; non-GST carriers receive ex-GST with A$0 GST on a Payment Statement.',
                      })}
                    />
                  </span>,
                  <span key="cloxRev" className="inline-flex items-center gap-1">
                    {t('adminJobs.pbColCloxRev', { defaultValue: 'CLOX Revenue' })}
                    <InfoHint
                      label="CLOX revenue info"
                      text={t('adminJobs.pbColCloxRevHint', {
                        defaultValue:
                          'CLOX net ex-GST margin after Carrier Payout and net GST payable to the ATO (Carrier Payout + CLOX Revenue + ATO GST = Sender Total).',
                      })}
                    />
                  </span>,
                  <span key="senderTotal" className="inline-flex items-center gap-1">
                    {t('adminJobs.pbColSenderTotal', { defaultValue: 'Sender Total' })}
                    <InfoHint
                      label="Sender total info"
                      text={t('adminJobs.pbColSenderTotalHint', {
                        defaultValue:
                          'Final total charged to the sender’s card upon accepting this bid (Freight Bid + Exclusive Sender Service Fee, if applicable).',
                      })}
                    />
                  </span>,
                ]}
                headerClassNames={[
                  undefined,
                  'text-right',
                  'text-right',
                  'text-right',
                  'text-right',
                  'text-right',
                ]}
                sortKeys={['carrier', 'bid', 'split', 'carrierNet', 'cloxRev', 'senderTotal']}
                sort={pricingSort}
              >
                {(() => {
                  const proposalById = new Map((job.proposals ?? []).map((pr) => [pr.id, pr]));
                  return pricingSort.sortedRows.map((p) => {
                  const rawProp = proposalById.get(p.proposalId);
                  const bidHasGst = p.amountGstCents > 0;
                  const carrierGstCents =
                    p.carrierNetGstCents ??
                    Math.max(0, p.carrierNetIncGstCents - p.carrierNetExGstCents);
                  const carrierHasGst = carrierGstCents > 0;
                  const isCarrierGstReg = p.carrierGstRegistered !== false;
                  const cloxMarginCents = p.cloxRevenueExGstCents ?? p.cloxTotalRevenueIncGstCents;
                  const netAtoGstCents = p.netGstPayableToAtoCents ?? 0;
                  return (
                    <tr key={p.proposalId} className="border-t border-clox-border-soft font-mono text-xs hover:bg-clox-surface-alt/40">
                      <td className="px-4 py-2.5 font-sans">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <PartyLink to={customerHref(p.carrierCompanyId)} className="font-semibold text-clox-ink">
                            {p.carrierName}
                          </PartyLink>
                          <StatusPill tone={proposalStatusTone(p.status)}>
                            {formatEnumLabel(p.status)}
                          </StatusPill>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              isCarrierGstReg
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'bg-clox-surface-alt text-clox-mute'
                            }`}
                          >
                            {isCarrierGstReg ? 'GST · RCTI' : 'No GST · Statement'}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-clox-mute">
                          {rawProp?.driver ? (
                            <span>
                              {t('adminJobs.driver')}:{' '}
                              <PartyLink
                                to={customerHref(p.carrierCompanyId, {
                                  tab: 'drivers',
                                  driverId: rawProp.driver.id,
                                })}
                                className="font-medium text-clox-ink"
                              >
                                {rawProp.driver.user?.name ||
                                  rawProp.driver.user?.email ||
                                  rawProp.driver.id.slice(0, 8)}
                              </PartyLink>
                            </span>
                          ) : null}
                          {rawProp?.vehicle ? (
                            <span>
                              <PartyLink
                                to={customerHref(p.carrierCompanyId, {
                                  tab: 'vehicles',
                                  vehicleId: rawProp.vehicle.id,
                                })}
                                className="font-medium text-clox-mute"
                              >
                                {rawProp.vehicle.registration || rawProp.vehicle.label || 'Truck'}
                              </PartyLink>
                              {p.vehicleClass ? ` · ${formatVehicleClassLabel(p.vehicleClass)}` : ''}
                            </span>
                          ) : p.vehicleClass ? (
                            <span>
                              {formatVehicleClassLabel(p.vehicleClass)}
                              {p.vehicleRegistration ? ` (Rego ${p.vehicleRegistration})` : ''}
                            </span>
                          ) : null}
                        </div>
                        {(rawProp?.etaMinutes || rawProp?.createdAt || rawProp?.dgDocument) ? (
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-clox-faint">
                            {rawProp?.etaMinutes ? (
                              <span>
                                {t('adminJobs.eta')}: {formatDurationMinutes(rawProp.etaMinutes)}
                              </span>
                            ) : null}
                            {rawProp?.createdAt ? (
                              <span>· {formatDateTime(rawProp.createdAt)}</span>
                            ) : null}
                            {rawProp?.dgDocument ? (
                              <button
                                type="button"
                                className="font-semibold text-clox-orange underline-offset-2 hover:underline"
                                onClick={() => void viewComplianceDoc(rawProp.dgDocument!.id)}
                              >
                                {t('adminJobs.viewDgLicence', { defaultValue: 'View DG licence' })}
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                        {requiredClassCode &&
                        p.vehicleClass &&
                        p.vehicleClass.toUpperCase() !== requiredClassCode.toUpperCase() ? (
                          <p className="mt-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                            {t('adminJobs.coversRequiredTruckNote', {
                              required: requiredClassLabel ?? formatVehicleClassLabel(requiredClassCode),
                              defaultValue: 'Larger truck covering {{required}} job',
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <p className="font-semibold text-clox-ink">
                          {formatDollars(p.amountIncGstCents)}
                          {bidHasGst ? ' inc GST' : ''}
                        </p>
                        <p className="text-[11px] text-clox-mute">
                          {bidHasGst
                            ? `Base ${formatDollars(p.amountExGstCents)} + ${formatDollars(p.amountGstCents)} GST`
                            : t('adminJobs.noGstAppliedShort', { defaultValue: 'No GST (0%)' })}
                        </p>
                        {!p.meetsRateFloor ? (
                          <span className="mt-0.5 inline-block rounded bg-rose-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-rose-700">
                            {t('adminJobs.pbBelowFloor', { defaultValue: 'Below floor' })}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-clox-mute">
                        <p>
                          {p.carrierPercent}% / {p.platformPercent}%
                        </p>
                        {p.carrierBonusPercent > 0 ? (
                          <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                            +{p.carrierBonusPercent}% extra carrier share
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatDollars(p.carrierNetIncGstCents)}
                          {carrierHasGst ? ' inc GST' : ''}
                        </p>
                        <p className="text-[11px] text-clox-mute">
                          {carrierHasGst
                            ? `${formatDollars(p.carrierNetExGstCents)} ex + ${formatDollars(carrierGstCents)} GST · RCTI`
                            : !isCarrierGstReg
                              ? t('adminJobs.carrierNoGstStatement', {
                                  defaultValue: 'No GST · Payment Statement',
                                })
                              : t('adminJobs.noGstAppliedShort', { defaultValue: 'No GST (0%)' })}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <p className="font-semibold text-clox-ink">
                          {formatDollars(cloxMarginCents)}
                          {bidHasGst ? ' ex GST' : ''}
                        </p>
                        <p className="font-sans text-[11px] text-clox-mute">
                          {t('adminJobs.pbCloxNetMarginSub', {
                            pct: p.platformPercent,
                            defaultValue: '{{pct}}% net margin',
                          })}
                          {netAtoGstCents > 0
                            ? ` · ${t('adminJobs.pbAtoGstSub', {
                                gst: formatDollars(netAtoGstCents),
                                defaultValue: 'ATO GST {{gst}}',
                              })}`
                            : ''}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <p className="font-semibold text-clox-ink">
                          {formatDollars(p.totalSenderPayableIncGstCents)}
                        </p>
                        <p className="font-sans text-[11px] text-clox-mute">
                          {p.senderFeeIncGstCents > 0 && p.senderFeeMode === 'EXCLUSIVE'
                            ? `${formatDollars(p.amountIncGstCents)} freight + ${formatDollars(p.senderFeeIncGstCents)} (${p.senderFeePercent}% fee)`
                            : p.senderFeeIncGstCents > 0 && p.senderFeeMode === 'INCLUSIVE'
                              ? `Includes ${p.senderFeePercent}% sender fee`
                              : t('adminJobs.pbSenderTotalFreightOnly', {
                                  defaultValue: 'Freight fare (no sender fee)',
                                })}
                        </p>
                      </td>
                    </tr>
                  );
                });
                })()}
              </DataTable>
            </div>
          )}
        </div>
      ) : null}

      {/* Payment & Escrow Events */}
      <div className="rounded-clox-md border border-clox-border bg-clox-surface p-6 shadow-clox-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('adminJobs.payments')}
            </h2>
            <p className="mt-0.5 text-xs text-clox-mute">
              {t('adminJobs.paymentsSubtitle', {
                defaultValue: 'Card charges and protected payment holds recorded for this job.',
              })}
            </p>
          </div>
          <span className="rounded bg-clox-surface-alt px-2.5 py-0.5 text-xs font-medium text-clox-mute">
            {job.paymentEvents?.length ?? 0}
          </span>
        </div>

        {paymentsSort.sortedRows.length === 0 ? (
          <p className="mt-4 text-sm text-clox-faint italic">
            {t('adminJobs.noPayments')}
          </p>
        ) : (
          <div className="mt-4">
            <DataTable
              minWidthClassName="min-w-[36rem]"
              headers={[
                t('adminJobs.colStatus'),
                t('adminJobs.amount'),
                t('adminJobs.stripeRef'),
                t('adminJobs.colCreated'),
              ]}
              headerClassNames={[undefined, 'text-right', undefined, undefined]}
              sortKeys={['status', 'amount', 'stripeRef', 'createdAt']}
              sort={paymentsSort}
            >
              {paymentsSort.sortedRows.map((evt) => (
                <tr key={evt.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/50">
                  <td className="px-4 py-2.5">
                    <StatusPill tone={paymentStatusTone(evt.status)}>
                      {formatEnumLabel(evt.status)}
                    </StatusPill>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-clox-ink">
                    <Money cents={evt.amountIncGstCents} />
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-clox-mute">
                    {evt.stripePaymentIntentId || t('dash')}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-clox-mute">
                    {formatDateTime(evt.createdAt)}
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        )}
      </div>
    </div>
  );
}
