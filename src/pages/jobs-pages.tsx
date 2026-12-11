import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  RefreshCw,
  Save,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { z } from 'zod';
import {
  acceptProposal,
  approveTripExceptionReplacement,
  cancelJob,
  createJob,
  getErrorDetail,
  getSenderJob,
  getSenderOnboarding,
  getRegionsMeta,
  getWaitPolicyMeta,
  getVehicleClassesMeta,
  listSenderJobs,
  listSenderSavedAddresses,
  listSenderSiteInductions,
  shortlistProposal,
  updateJobSiteInduction,
  isAxiosError,
  openDocumentContent,
  previewJobRoute,
  previewProposalCharge,
  recommendVehicle,
  rejectTripExceptionReplacement,
  requestPublishJob,
  resolveAuLocality,
  syncJobPayment,
  updateJob,
  updateJobReceiver,
  uploadAndConfirmDocument,
  type AcceptProposalResult,
  type JobRouteEstimate,
  type JobSummary,
} from '@/lib/api';
import { AuLocalityPicker } from '@/components/au-locality-picker';
import { JobRateFloorPanel } from '@/components/job-rate-floor-panel';
import {
  formatTrailerBodyLabel,
  getPalletCapacityGuidance,
  isTrailerEquipmentClass,
  SENDER_TRAILER_BODY_OPTIONS,
  type TrailerBodyType,
} from '@/lib/trailer-equipment';
import { SenderSavedAddressPicker } from '@/components/sender-saved-address-picker';
import { RouteMap, type MapStopPin } from '@/features/maps';
import { ScaPaymentConfirm } from '@/components/stripe/ScaPaymentConfirm';
import { useRateFloorPreview } from '@/lib/use-rate-floor-preview';
import {
  Button,
  ChoiceCheck,
  ChoiceCheckbox,
  CollapsibleSection,
  DataCardList,
  DataTable,
  Field,
  FileInput,
  Notice,
  PaginationBar,
  RadioCardGroup,
  ResponsiveDataView,
  Select,
  StatusFilterChips,
  StatusPill,
  StepChips,
  ValidationErrorSummary,
  ViewModeToggle,
  useClientPagination,
  useConfirm,
  useDataViewMode,
  useToast,
  type ValidationErrorItem,
} from '@/components/ui';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import { cn } from '@/lib/cn';
import { formatDollars } from '@/lib/currency';
import {
  inductionStatusLabel,
  inductionStatusTone,
  type SiteInductionMode,
} from '@/lib/site-induction';
import {
  defaultPickupDatetimeLocal,
  pickupPresetDatetimeLocal,
  type PickupTimingPreset,
  formatDateTime,
  formatLocationDateTime,
  fromDatetimeLocalValue,
  isDatetimeLocalNotInPast,
  minDatetimeLocalValue,
  toDatetimeLocalValue,
} from '@/lib/datetime';
import {
  countByBucket,
  filterAndSortByBucket,
  statusAccentClass,
  type ListStatusTone,
} from '@/lib/status-list';
import {
  resolveSenderAssignmentStatusLabel,
  resolveSenderJobLifecycleDisplay,
} from '@/lib/sender-job-lifecycle';
import { jobStatusTone } from '@/lib/status-tone';
import {
  AU_STATE_OPTIONS,
  CLOX_LOAD_TYPES,
  CLOX_VEHICLE_SPECS,
  MAX_JOB_CHARGEABLE_WEIGHT_KG,
  MAX_JOB_DEAD_WEIGHT_KG,
  MAX_JOB_HEIGHT_CM,
  MAX_JOB_LENGTH_CM,
  MAX_JOB_WIDTH_CM,
  STATE_STOP_DEFAULTS,
  VEHICLE_CLASS_RANK,
  auPostcodeErrorForState,
  chargeableWeightKg,
  getStateStopDefaults,
  isChargeableOverLimit,
  isValidAuPostcodeForState,
  ensureDefaultSubtypesForParents,
  nextLoadTypeSubtypesOnToggle,
  nextLoadTypesOnParentToggle,
  normalizeLoadTypesSelection,
  optionalPhoneSchema,
  parentsMissingRequiredSubtype,
  positiveNumberFromInputSchema,
  requiredPhoneSchema,
  subtypeParentCode,
} from '@/lib/validation';
import {
  buildStopLoadProfile,
  classWeightKgFromProfile,
  type StopLoadProfile,
} from '@/lib/job-stop-load';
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

type SenderJobBucket =
  | 'draft'
  | 'bidding'
  | 'assigned'
  | 'in_transit'
  | 'completed'
  | 'closed';
type SenderJobFilter = 'all' | SenderJobBucket;

const SENDER_JOB_FILTERS = [
  'all',
  'draft',
  'bidding',
  'assigned',
  'in_transit',
  'completed',
  'closed',
] as const satisfies readonly SenderJobFilter[];

const SENDER_JOB_SORT: Record<SenderJobBucket, number> = {
  bidding: 0,
  assigned: 1,
  in_transit: 2,
  draft: 3,
  completed: 4,
  closed: 5,
};

const SENDER_JOB_TONE: Record<SenderJobBucket, ListStatusTone> = {
  draft: 'neutral',
  bidding: 'warn',
  assigned: 'info',
  in_transit: 'info',
  completed: 'ok',
  closed: 'danger',
};

function senderJobBucket(job: JobSummary): SenderJobBucket {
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

function canRepeatOrRepostJob(status: string): 'book_again' | 'repost' | null {
  if (status === 'COMPLETED') return 'book_again';
  if (status === 'CANCELLED' || status === 'EXPIRED') return 'repost';
  return null;
}

function formatWhen(value: string | null | undefined) {
  if (!value) return null;
  const formatted = formatDateTime(value);
  return formatted === '—' ? null : formatted;
}

function formatPickupWhen(
  value: string | null | undefined,
  state?: string | null,
) {
  if (!value) return null;
  const formatted = formatLocationDateTime(value, state);
  return formatted === '—' ? null : formatted;
}

export function JobsListPage() {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.role);
  const [viewMode, setViewMode] = useDataViewMode('jobs', 'list');
  const [statusFilter, setStatusFilter] = useState<SenderJobFilter>('all');
  const jobs = useQuery({
    queryKey: ['jobs', 'list'],
    queryFn: () => listSenderJobs(),
    enabled: role === AppRole.SENDER,
  });
  const senderOnboarding = useQuery({
    queryKey: ['sender', 'onboarding'],
    queryFn: getSenderOnboarding,
    enabled: role === AppRole.SENDER,
    staleTime: 30_000,
  });
  const canPublishLive = Boolean(
    senderOnboarding.data?.goNoGo.canPublishLive ??
      senderOnboarding.data?.goNoGo.canBook,
  );

  const [searchQuery, setSearchQuery] = useState('');
  const items = jobs.data ?? [];
  const filterCounts = useMemo(
    () => countByBucket(items, senderJobBucket, SENDER_JOB_FILTERS),
    [items],
  );
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const searched = q
      ? items.filter((j) => {
          const haystack = [
            j.title,
            j.id,
            j.minVehicleClass,
            j.pricingModel,
            ...(j.stops ?? []).flatMap((s) => [s.suburb, s.state, s.postcode]),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(q);
        })
      : items;
    const sorted = filterAndSortByBucket(
      searched,
      senderJobBucket,
      statusFilter,
      SENDER_JOB_SORT,
    );
    // Within the same status bucket, jobs with open bids float first.
    return [...sorted].sort((a, b) => {
      const bucketDiff =
        SENDER_JOB_SORT[senderJobBucket(a)] - SENDER_JOB_SORT[senderJobBucket(b)];
      if (bucketDiff !== 0) return bucketDiff;
      const aBids = a.openProposalCount ?? 0;
      const bBids = b.openProposalCount ?? 0;
      if (aBids > 0 !== bBids > 0) return aBids > 0 ? -1 : 1;
      return bBids - aBids;
    });
  }, [items, searchQuery, statusFilter]);

  const {
    page,
    setPage,
    totalPages,
    pagedItems: pagedFilteredItems,
  } = useClientPagination(filteredItems, 10);

  if (role !== AppRole.SENDER) return <Navigate to="/" replace />;
  if (jobs.isLoading) return <LoadingBlock label={t('jobs.loadingList')} />;

  const jobCard = (j: JobSummary) => {
    const bucket = senderJobBucket(j);
    const lifecycle = resolveSenderJobLifecycleDisplay(j);
    const created = formatWhen(j.createdAt);
    const completed = formatWhen(j.completedAt);
    const pickup = formatPickupWhen(j.pickupAt);
    const openBids = j.openProposalCount ?? 0;
    const hasOpenBids = openBids > 0;
    const accentTone = lifecycle.isPendingPayment
      ? 'warn'
      : lifecycle.isPaidAndLocked
        ? 'ok'
        : SENDER_JOB_TONE[bucket];
    return (
      <Link
        to={`/jobs/${j.id}`}
        className={cn(
          'block h-full rounded-clox-md border p-4 shadow-clox-1 transition hover:border-clox-orange',
          statusAccentClass(accentTone),
          hasOpenBids && 'ring-1 ring-[var(--status-warn)]/50',
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold text-clox-ink">
              {j.title ?? j.id.slice(0, 8)}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-clox-faint">
              {j.id.slice(0, 8)} · {j.pricingModel}
              {j.minVehicleClass ? ` · min ${j.minVehicleClass}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <StatusPill tone={lifecycle.tone}>
              {t(lifecycle.labelKey, { defaultValue: lifecycle.defaultLabel })}
            </StatusPill>
            {hasOpenBids ? (
              <StatusPill tone="warn">
                {t('jobs.bidsWaiting', { count: openBids })}
              </StatusPill>
            ) : bucket === 'bidding' ? (
              <StatusPill tone="neutral">{t('jobs.noBidsYetShort')}</StatusPill>
            ) : null}
          </div>
        </div>
        <p className="mt-2 text-sm text-clox-mute">
          {j.estimate.incGstCents != null
            ? formatDollars(j.estimate.incGstCents)
            : t('dash')}
        </p>
        <div className="mt-2 space-y-0.5 text-[11px] text-clox-faint">
          {pickup ? (
            <p>{t('jobs.pickupAtLine', { when: pickup })}</p>
          ) : null}
          {created ? (
            <p>{t('jobs.createdAt', { when: created })}</p>
          ) : null}
          {completed ? (
            <p>{t('jobs.completedAt', { when: completed })}</p>
          ) : null}
        </div>
        {(() => {
          const repeatAction = canRepeatOrRepostJob(j.status);
          if (!repeatAction) return null;
          return (
            <div className="mt-2.5 flex justify-end border-t border-clox-border-soft pt-2">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  navigate(`/jobs/new?cloneFrom=${j.id}`);
                }}
                className="text-xs font-semibold text-clox-orange hover:underline"
              >
                {repeatAction === 'book_again'
                  ? t('jobs.bookAgain', { defaultValue: 'Book again' })
                  : t('jobs.repostJob', { defaultValue: 'Repost job' })}
              </button>
            </div>
          );
        })()}
      </Link>
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink">{t('jobs.listTitle')}</h1>
          <p className="mt-1 text-sm text-clox-mute">{t('jobs.listSubtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewModeToggle value={viewMode} onChange={setViewMode} className="hidden sm:inline-flex" />
          <Link to="/jobs/new" className="clox-btn clox-btn-cta">
            {t('jobs.newJob')}
          </Link>
        </div>
      </div>
      {jobs.isError ? (
        <Notice tone="error" className="mt-4">
          {getErrorDetail(jobs.error)}
        </Notice>
      ) : null}
      {senderOnboarding.data && !canPublishLive ? (
        <Notice tone="info" className="mt-4">
          {t('jobs.draftFirstBanner', {
            defaultValue:
              'You can draft jobs now. Live marketplace publish needs Ops verification and a complete invoice profile.',
          })}{' '}
          <Link
            to="/sender/onboarding"
            className="font-semibold text-clox-orange hover:underline"
          >
            {t('jobs.continueVerification', { defaultValue: 'Continue verification' })}
          </Link>
        </Notice>
      ) : null}

      <div className="mt-4 sm:hidden">
        <ViewModeToggle value={viewMode} onChange={setViewMode} />
      </div>

      {items.length > 0 ? (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <StatusFilterChips
            options={SENDER_JOB_FILTERS}
            value={statusFilter}
            counts={filterCounts}
            onChange={setStatusFilter}
            getLabel={(key) => t(`jobs.filter.${key}`)}
            aria-label={t('jobs.filterLabel')}
          />
          <div className="w-full sm:w-64">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              aria-label={t('jobs.searchLabel', { defaultValue: 'Search jobs' })}
              placeholder={t('jobs.searchPlaceholder', {
                defaultValue: 'Search suburb, title, or ID…',
              })}
              className="clox-field-control py-1.5 text-xs"
            />
          </div>
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="mt-6">
          <EmptyBlock title={t('jobs.emptyTitle')} description={t('jobs.emptyHint')} />
        </div>
      ) : filteredItems.length === 0 ? (
        <p className="mt-6 text-sm text-clox-faint">{t('jobs.emptyFilter')}</p>
      ) : viewMode === 'grid' ? (
        <>
          <DataCardList
            className="mt-6"
            items={pagedFilteredItems}
            getKey={(j) => j.id}
            mode="grid"
            renderItem={jobCard}
          />
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      ) : (
        <>
          <ResponsiveDataView
            className="mt-6"
            cards={
              <DataCardList
                items={pagedFilteredItems}
                getKey={(j) => j.id}
                mode="list"
                renderItem={jobCard}
              />
            }
            table={
              <DataTable
                minWidthClassName="min-w-[56rem]"
                headers={[
                  t('jobs.colTitle'),
                  t('jobs.colStatus'),
                  t('jobs.colPricing'),
                  t('jobs.colClass'),
                  t('jobs.colEstimate'),
                  t('jobs.colBids'),
                  t('jobs.colCreated'),
                  t('jobs.colCompleted'),
                  t('jobs.colActions', { defaultValue: 'Actions' }),
                ]}
              >
                {pagedFilteredItems.map((j) => {
                  const openBids = j.openProposalCount ?? 0;
                  const hasOpenBids = openBids > 0;
                  const bucket = senderJobBucket(j);
                  const lifecycle = resolveSenderJobLifecycleDisplay(j);
                  const accentTone = lifecycle.isPendingPayment
                    ? 'warn'
                    : lifecycle.isPaidAndLocked
                      ? 'ok'
                      : SENDER_JOB_TONE[bucket];
                  return (
                    <tr
                      key={j.id}
                      className={cn(
                        'border-t border-clox-border-soft hover:bg-clox-surface-alt/60',
                        statusAccentClass(accentTone),
                        hasOpenBids &&
                          'bg-[color-mix(in_srgb,var(--status-warn-bg)_35%,transparent)]',
                      )}
                    >
                      <td className="px-4 py-3">
                        <Link
                          to={`/jobs/${j.id}`}
                          className="font-medium text-clox-ink hover:text-clox-orange"
                        >
                          {j.title ?? j.id.slice(0, 8)}
                        </Link>
                        <p className="font-mono text-[11px] text-clox-faint">
                          {j.id.slice(0, 8)}
                        </p>
                        {formatPickupWhen(j.pickupAt) ? (
                          <p className="mt-0.5 text-[11px] text-clox-mute">
                            {t('jobs.pickupAtLine', {
                              when: formatPickupWhen(j.pickupAt),
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill tone={lifecycle.tone}>
                          {t(lifecycle.labelKey, { defaultValue: lifecycle.defaultLabel })}
                        </StatusPill>
                      </td>
                      <td className="px-4 py-3 text-clox-mute">{j.pricingModel}</td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {j.minVehicleClass ?? t('dash')}
                      </td>
                      <td className="px-4 py-3 text-clox-mute">
                        {j.estimate.incGstCents != null
                          ? formatDollars(j.estimate.incGstCents)
                          : t('dash')}
                      </td>
                      <td className="px-4 py-3">
                        {hasOpenBids ? (
                          <StatusPill tone="warn">
                            {t('jobs.bidsWaiting', { count: openBids })}
                          </StatusPill>
                        ) : bucket === 'bidding' ? (
                          <span className="text-xs text-clox-faint">
                            {t('jobs.noBidsYetShort')}
                          </span>
                        ) : (
                          <span className="text-xs text-clox-faint">{t('dash')}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-clox-mute">
                        {formatWhen(j.createdAt) ?? t('dash')}
                      </td>
                      <td className="px-4 py-3 text-xs text-clox-mute">
                        {formatWhen(j.completedAt) ?? t('dash')}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {(() => {
                          const repeatAction = canRepeatOrRepostJob(j.status);
                          if (!repeatAction) {
                            return <span className="text-clox-faint">{t('dash')}</span>;
                          }
                          return (
                            <Link
                              to={`/jobs/new?cloneFrom=${j.id}`}
                              className="font-semibold text-clox-orange hover:underline"
                            >
                              {repeatAction === 'book_again'
                                ? t('jobs.bookAgain', { defaultValue: 'Book again' })
                                : t('jobs.repostJob', { defaultValue: 'Repost job' })}
                            </Link>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </DataTable>
            }
          />
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

function formatAbn(val?: string | null) {
  if (!val) return '';
  const digits = val.replace(/\D/g, '');
  if (digits.length !== 11) return val;
  return `${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 11)}`;
}

const STATE_ANCHOR_COORDS: Record<string, { lat: number; lng: number }> = {
  VIC: { lat: -37.8136, lng: 144.9631 },
  NSW: { lat: -33.8688, lng: 151.2093 },
  QLD: { lat: -27.4705, lng: 153.026 },
  WA: { lat: -31.9523, lng: 115.8613 },
  SA: { lat: -34.9285, lng: 138.6007 },
  TAS: { lat: -42.8821, lng: 147.3272 },
  ACT: { lat: -35.2809, lng: 149.13 },
  NT: { lat: -12.4634, lng: 130.8456 },
};

type ResolvedStopCoord = {
  lat: number;
  lng: number;
  addressKey: string;
  pinned?: boolean;
};

type StopCoordsMap = Record<string, ResolvedStopCoord>;

const localityCoordCache = new Map<string, { lat: number; lng: number }>();

function makeStopAddressKey(state: string, postcode: string, suburb: string): string {
  return `${state.trim().toUpperCase()}|${postcode.trim()}|${suburb.trim().toUpperCase()}`;
}

async function resolveLocalityCached(
  state: string,
  postcode: string,
  suburb: string,
): Promise<{ lat: number; lng: number }> {
  const key = makeStopAddressKey(state, postcode, suburb);
  const cached = localityCoordCache.get(key);
  if (cached) return cached;
  try {
    const res = await resolveAuLocality({ suburb, state, postcode });
    const pt = { lat: res.lat, lng: res.lng };
    localityCoordCache.set(key, pt);
    return pt;
  } catch {
    const base = STATE_ANCHOR_COORDS[state.trim().toUpperCase()] ?? STATE_ANCHOR_COORDS.VIC!;
    return { lat: base.lat, lng: base.lng };
  }
}

function fallbackStopCoords(state: string, coordsMap?: StopCoordsMap, stopKey?: string) {
  const hit = stopKey ? coordsMap?.[stopKey] : undefined;
  if (hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lng)) {
    return { lat: hit.lat, lng: hit.lng };
  }
  const base = STATE_ANCHOR_COORDS[state.toUpperCase()] ?? STATE_ANCHOR_COORDS.VIC!;
  return { lat: base.lat, lng: base.lng };
}

function hydrateStopCoordsFromStops(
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

type ExtraPickupStopForm = {
  addressLine: string;
  suburb: string;
  state: string;
  postcode: string;
  weightKg?: number;
};

type ExtraDropoffStopForm = {
  addressLine: string;
  suburb: string;
  state: string;
  postcode: string;
  weightKg?: number;
  receiverName?: string;
  receiverEmail?: string;
};

type JobCreateForm = {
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
  if (val === 'RAISED_DOCK' || val === 'DOCK') return 'Raised Loading Dock (48-52 inches)';
  if (val === 'GROUND_LEVEL' || val === 'GROUND') return 'Ground Level';
  if (val === 'FORKLIFT_REQUIRED' || val === 'FORKLIFT') return 'Forklift Required';
  return val;
}

/** Single-stop routes beyond this distance are locked to Per-km (AU linehaul). */
const LINEHAUL_LOCK_KM = 250;

/** Form / API default when a stop weight is missing or NaN from empty number inputs. */
const DEFAULT_STOP_WEIGHT_KG = 800;

function positiveWeightKg(...candidates: unknown[]): number {
  for (const candidate of candidates) {
    const n = typeof candidate === 'number' ? candidate : Number(candidate);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return DEFAULT_STOP_WEIGHT_KG;
}

function buildStopsFromForm(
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
    Partial<Pick<JobCreateForm, 'deadWeightKg' | 'siteInductionUrl' | 'dropoffInductionUrl'>>,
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
      ...(values.dropoffInductionUrl?.trim() && values.siteInductionUrl?.trim()
        ? { siteInductionUrl: values.siteInductionUrl.trim() }
        : {}),
    },
  ];

  if (values.pricingModel === 'HOURLY' && Array.isArray(values.extraPickups)) {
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

  if (values.pricingModel === 'HOURLY' && Array.isArray(values.extraDropoffs)) {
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

function buildJobTitle(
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
  return `${origin} → ${destination} · ${values.pricingModel} · ${values.deadWeightKg}kg`;
}

function buildJobPayload(values: JobCreateForm, coordsMap?: StopCoordsMap) {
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
    siteInductionUrl: values.siteInductionUrl?.trim() || null,
    siteInductionNotes: values.siteInductionNotes?.trim() || null,
    siteInductionMode: values.siteInductionMode ?? 'REQUIRED_AFTER_AWARD',
    siteInductionDeadlineHours: values.siteInductionDeadlineHours ?? 24,
    siteDisclaimerAccepted: true as const,
    stops,
  };
}

export function JobCreatePage() {
  return <JobDraftForm mode="create" />;
}

export function JobEditPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const navigate = useNavigate();
  const toast = useToast();

  const existing = useQuery({
    queryKey: ['jobs', id],
    queryFn: () => getSenderJob(id),
    enabled: role === AppRole.SENDER && Boolean(id),
  });

  useEffect(() => {
    if (!existing.data?.editability) return;
    if (existing.data.editability.mode === 'NONE') {
      toast.warn(existing.data.editability.reason || t('jobs.editNotAllowed'));
      navigate(`/jobs/${id}`, { replace: true });
    }
  }, [existing.data, id, navigate, t, toast]);

  if (role !== AppRole.SENDER) return <Navigate to="/" replace />;
  if (existing.isLoading) return <LoadingBlock label={t('jobs.loadingDetail')} />;
  if (existing.isError || !existing.data) {
    return <Notice tone="error">{getErrorDetail(existing.error)}</Notice>;
  }

  const mode = existing.data.editability?.mode ?? 'NONE';
  if (mode === 'RECEIVER') {
    return <JobReceiverForm jobId={id} job={existing.data} />;
  }
  if (mode === 'FULL') {
    return <JobDraftForm mode="edit" jobId={id} />;
  }
  return <LoadingBlock label={t('jobs.loadingDetail')} />;
}

type ReceiverWizardStep = 'primary' | 'dropoffs';

function JobReceiverForm({ jobId, job }: { jobId: string; job: JobSummary }) {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();

  const dropoffs = (job.stops ?? []).filter((s) => s.stopType === 'DROPOFF' && s.id);
  const hasMultiDropoffs = dropoffs.length > 1;
  const [step, setStep] = useState<ReceiverWizardStep>('primary');

  const schema = z.object({
    receiverName: z.string().trim().min(1, t('validation.receiverNameRequired')),
    receiverEmail: z
      .string()
      .trim()
      .min(1, t('validation.receiverEmailRequired'))
      .email(t('validation.receiverEmailInvalid')),
    receiverPhone: requiredPhoneSchema(
      t('validation.receiverPhoneRequired', { defaultValue: 'Enter receiver phone number' }),
      t('validation.receiverPhoneInvalid', {
        defaultValue: 'Enter a valid Australian phone number (e.g. 04xx xxx xxx or +61...)',
      }),
    ),
    receiverAltEmail: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || z.string().email().safeParse(v).success, {
        message: t('validation.receiverEmailInvalid'),
      }),
    receiverAltPhone: optionalPhoneSchema(
      t('validation.receiverPhoneInvalid', {
        defaultValue: 'Enter a valid Australian phone number (e.g. 04xx xxx xxx or +61...)',
      }),
    ),
  });

  type ReceiverForm = z.infer<typeof schema>;

  const form = useForm<ReceiverForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      receiverName: job.receiverName || '',
      receiverEmail: job.receiverEmail || '',
      receiverPhone: job.receiverPhone || '',
      receiverAltEmail: job.receiverAltEmail || '',
      receiverAltPhone: job.receiverAltPhone || '',
    },
  });

  const [stopReceivers, setStopReceivers] = useState<
    Record<string, { receiverName: string; receiverEmail: string }>
  >(() => {
    const initial: Record<string, { receiverName: string; receiverEmail: string }> = {};
    for (const s of dropoffs) {
      if (!s.id) continue;
      initial[s.id] = {
        receiverName: s.receiverName || job.receiverName || '',
        receiverEmail: s.receiverEmail || job.receiverEmail || '',
      };
    }
    return initial;
  });

  const mutation = useMutation({
    mutationFn: (values: ReceiverForm) =>
      updateJobReceiver(jobId, {
        receiverName: values.receiverName.trim(),
        receiverEmail: values.receiverEmail.trim(),
        receiverPhone: values.receiverPhone.trim(),
        receiverAltEmail: values.receiverAltEmail?.trim() || null,
        receiverAltPhone: values.receiverAltPhone?.trim() || null,
        stops: dropoffs
          .filter((s): s is typeof s & { id: string } => Boolean(s.id))
          .map((s) => ({
            id: s.id,
            receiverName: stopReceivers[s.id]?.receiverName?.trim() || null,
            receiverEmail: stopReceivers[s.id]?.receiverEmail?.trim() || null,
          })),
      }),
    onSuccess: async () => {
      toast.success(t('jobs.receiverUpdated'));
      await qc.invalidateQueries({ queryKey: ['jobs', jobId] });
      navigate(`/jobs/${jobId}`, { replace: true });
    },
  });

  const goNextFromPrimary = async () => {
    const ok = await form.trigger([
      'receiverName',
      'receiverEmail',
      'receiverPhone',
      'receiverAltEmail',
      'receiverAltPhone',
    ]);
    if (!ok) return;
    if (hasMultiDropoffs) {
      setStep('dropoffs');
      return;
    }
    await form.handleSubmit((values) => mutation.mutate(values))();
  };

  const selectReceiverStep = async (next: ReceiverWizardStep) => {
    if (next === step) return;
    if (next === 'dropoffs' && step === 'primary') {
      const ok = await form.trigger([
        'receiverName',
        'receiverEmail',
        'receiverPhone',
        'receiverAltEmail',
        'receiverAltPhone',
      ]);
      if (!ok) return;
    }
    setStep(next);
  };

  const primaryFields = (
    <>
      <Field
        label={t('jobs.receiverName')}
        required
        error={form.formState.errors.receiverName?.message}
        {...form.register('receiverName')}
      />
      <Field
        label={t('jobs.receiverEmail')}
        required
        type="email"
        error={form.formState.errors.receiverEmail?.message}
        {...form.register('receiverEmail')}
      />
      <Field
        label={t('jobs.receiverPhone')}
        required
        type="tel"
        placeholder={t('jobs.placeholderReceiverPhone', { defaultValue: '+61 400 000 000' })}
        error={form.formState.errors.receiverPhone?.message}
        {...form.register('receiverPhone')}
      />
      <div className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-2">
        <Field
          label={t('jobs.receiverAltEmail', { defaultValue: 'Alternate Email (optional)' })}
          type="email"
          placeholder={t('jobs.placeholderReceiverAltEmail', {
            defaultValue: 'secondary@example.com',
          })}
          error={form.formState.errors.receiverAltEmail?.message}
          {...form.register('receiverAltEmail')}
        />
        <Field
          label={t('jobs.receiverAltPhone', { defaultValue: 'Alternate Phone (optional)' })}
          type="tel"
          placeholder={t('jobs.placeholderReceiverAltPhone', {
            defaultValue: '+61 3 9000 0000',
          })}
          error={form.formState.errors.receiverAltPhone?.message}
          {...form.register('receiverAltPhone')}
        />
      </div>
    </>
  );

  const dropoffFields = dropoffs.map((s) =>
    s.id ? (
      <div
        key={s.id}
        className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4"
      >
        <p className="mb-3 text-sm font-semibold text-clox-ink">
          {t('jobs.dropoffReceiver', {
            suburb: s.suburb ?? s.sequence,
          })}
        </p>
        <Field
          label={t('jobs.receiverName')}
          value={stopReceivers[s.id]?.receiverName ?? ''}
          onChange={(e) =>
            setStopReceivers((prev) => ({
              ...prev,
              [s.id!]: {
                receiverName: e.target.value,
                receiverEmail: prev[s.id!]?.receiverEmail ?? '',
              },
            }))
          }
        />
        <Field
          label={t('jobs.receiverEmail')}
          type="email"
          value={stopReceivers[s.id]?.receiverEmail ?? ''}
          onChange={(e) =>
            setStopReceivers((prev) => ({
              ...prev,
              [s.id!]: {
                receiverName: prev[s.id!]?.receiverName ?? '',
                receiverEmail: e.target.value,
              },
            }))
          }
        />
      </div>
    ) : null,
  );

  return (
    <div className="max-w-2xl">
      <Link to={`/jobs/${jobId}`} className="text-sm text-clox-orange hover:underline">
        ← {t('jobs.backToJob')}
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-clox-ink">
            {t('jobs.editReceiverTitle')}
          </h1>
          <p className="mt-1 text-sm text-clox-mute">{t('jobs.editReceiverHint')}</p>
        </div>
        <StatusPill tone={jobStatusTone(job.status)}>
          {t(`jobStatuses.${job.status}`, { defaultValue: job.status })}
        </StatusPill>
      </div>

      {hasMultiDropoffs ? (
        <StepChips
          className="mt-4"
          current={step}
          steps={[
            { id: 'primary', label: t('jobs.wizard.stepPrimary') },
            { id: 'dropoffs', label: t('jobs.wizard.stepDropoffs') },
          ]}
          onStepSelect={(id) => void selectReceiverStep(id as ReceiverWizardStep)}
          canSelectStep={() => true}
        />
      ) : null}

      <form
        className="mt-6"
        onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
        noValidate
      >
        {(!hasMultiDropoffs || step === 'primary') && primaryFields}
        {hasMultiDropoffs && step === 'dropoffs' ? (
          <div className="space-y-4">{dropoffFields}</div>
        ) : null}

        {mutation.isError ? (
          <Notice tone="error" className="mt-4">
            {getErrorDetail(mutation.error)}
          </Notice>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {hasMultiDropoffs && step === 'dropoffs' ? (
            <Button type="button" variant="secondary" onClick={() => setStep('primary')}>
              {t('jobs.wizard.back')}
            </Button>
          ) : null}
          <Link to={`/jobs/${jobId}`} className="clox-btn clox-btn-ghost">
            {t('jobs.wizard.cancel')}
          </Link>
          {hasMultiDropoffs && step === 'primary' ? (
            <Button type="button" variant="cta" onClick={() => void goNextFromPrimary()}>
              {t('jobs.wizard.next')}
            </Button>
          ) : (
            <Button type="submit" variant="cta" disabled={mutation.isPending}>
              {mutation.isPending ? t('submitting') : t('jobs.saveReceiver')}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

/** Load-first (AU freight): what you move shapes route, vehicle and price. */
const DRAFT_WIZARD_STEPS = ['load', 'route', 'truck', 'confirm'] as const;
type DraftWizardStep = (typeof DRAFT_WIZARD_STEPS)[number];

const DRAFT_STEP_FIELDS: Record<DraftWizardStep, (keyof JobCreateForm)[]> = {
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

const JOB_FIELD_LABELS: Partial<Record<keyof JobCreateForm, string>> = {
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

function collectStepValidationErrors(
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

const AU_CARGO_PRESETS = [
  { id: 'au_pallet', label: 'AU Pallet (1165×1165)', lengthCm: 116.5, widthCm: 116.5, heightCm: 120, defaultUnitKg: 500 },
  { id: 'euro_pallet', label: 'Euro Pallet (1200×800)', lengthCm: 120, widthCm: 80, heightCm: 120, defaultUnitKg: 400 },
  { id: 'half_skid', label: 'Half Skid (600×600)', lengthCm: 60, widthCm: 60, heightCm: 90, defaultUnitKg: 150 },
  { id: 'carton', label: 'Carton (500×400)', lengthCm: 50, widthCm: 40, heightCm: 40, defaultUnitKg: 20 },
] as const;

function StopLoadProfileSummary({
  isMultiStop,
  loadProfile,
  deadWeightKg,
  chargeableKg,
  recommendedVehicleClass,
  className = 'mb-4',
}: {
  isMultiStop: boolean;
  loadProfile: StopLoadProfile;
  deadWeightKg: number;
  chargeableKg: number | null;
  recommendedVehicleClass?: string | null;
  className?: string;
}) {
  const { t } = useTranslation('common');

  if (isMultiStop && loadProfile.hasStopWeights) {
    return (
      <Notice tone={loadProfile.ok ? 'info' : 'warn'} className={className}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-clox-ink">
            {t('jobs.loadProfileSummary', {
              defaultValue:
                'Peak onboard {{peak}} kg · Total freight {{total}} kg',
              peak: loadProfile.peakOnboardKg,
              total: loadProfile.totalPickupKg,
            })}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {chargeableKg != null && chargeableKg > 0 ? (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {t('jobs.chargeableBadge', {
                  defaultValue: 'Chargeable: {{kg}} kg',
                  kg: chargeableKg.toFixed(1),
                })}
              </span>
            ) : null}
            {recommendedVehicleClass ? (
              <span className="rounded-full bg-clox-surface px-2.5 py-0.5 text-xs font-semibold text-clox-orange border border-clox-border">
                {t('jobs.suggestedClassBadge', {
                  defaultValue: 'Suggested: {{class}}',
                  class: recommendedVehicleClass,
                })}
              </span>
            ) : null}
          </div>
        </div>
        <ul className="mt-2 space-y-0.5 text-xs text-clox-mute">
          {loadProfile.segments.map((seg) => (
            <li key={`${seg.sequence}-${seg.stopType}`}>
              #{seg.sequence + 1}{' '}
              {seg.stopType === 'PICKUP'
                ? t('jobs.stopTypePickup', { defaultValue: 'Pickup' })
                : t('jobs.stopTypeDropoff', { defaultValue: 'Drop-off' })}
              {seg.weightKg != null ? ` ${seg.weightKg} kg` : ''} → onboard{' '}
              {seg.onboardKgAfter} kg
            </li>
          ))}
        </ul>
        {!loadProfile.ok ? (
          <p className="mt-2 text-xs font-medium">{loadProfile.errors[0]}</p>
        ) : null}
      </Notice>
    );
  }

  if (deadWeightKg <= 0 && (chargeableKg == null || chargeableKg <= 0)) {
    return null;
  }

  const isVolumetricHigher =
    chargeableKg != null && deadWeightKg > 0 && chargeableKg > deadWeightKg + 0.1;

  return (
    <Notice tone="info" className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-clox-ink">
          {t('jobs.singleLoadSummary', {
            defaultValue: 'Total load: {{weight}} kg',
            weight: deadWeightKg > 0 ? deadWeightKg : chargeableKg?.toFixed(1),
          })}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {chargeableKg != null && chargeableKg > 0 ? (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {t('jobs.chargeableBadge', {
                defaultValue: 'Chargeable: {{kg}} kg',
                kg: chargeableKg.toFixed(1),
              })}
            </span>
          ) : null}
          {recommendedVehicleClass ? (
            <span className="rounded-full bg-clox-surface px-2.5 py-0.5 text-xs font-semibold text-clox-orange border border-clox-border">
              {t('jobs.suggestedClassBadge', {
                defaultValue: 'Suggested: {{class}}',
                class: recommendedVehicleClass,
              })}
            </span>
          ) : null}
        </div>
      </div>
      {isVolumetricHigher ? (
        <p className="mt-1 text-xs text-clox-mute">
          {t('jobs.volumetricDrivesClassHint', {
            defaultValue:
              'Volumetric weight exceeds dead weight and drives vehicle class selection.',
          })}
        </p>
      ) : null}
    </Notice>
  );
}

/**
 * `guest`: compose before any account exists (public route). Draft is kept in this
 * browser only; Publish sends the sender to register → OTP, then the draft is claimed.
 */
export function JobDraftForm({
  mode,
  jobId = '',
  guest = false,
}: {
  mode: 'create' | 'edit';
  jobId?: string;
  guest?: boolean;
}) {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const authEmail = useAuthStore((s) => s.email);
  const principalId = useAuthStore((s) => s.principalId);
  const senderDraftScope = (principalId || authEmail || '').trim();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const isEdit = mode === 'edit';
  const cloneFromId = !isEdit ? searchParams.get('cloneFrom') : null;
  const isClaimingGuestDraft =
    !isEdit && !guest && searchParams.get(GUEST_CLAIM_QUERY) === '1';
  /** Public read-only meta/previews work without an account (guest) or as a sender. */
  const canUsePublicPreviews = guest || role === AppRole.SENDER;
  const [step, setStep] = useState<DraftWizardStep>('load');
  const cancelTo = isEdit && jobId ? `/jobs/${jobId}` : '/jobs';

  const savedAddressesQuery = useQuery({
    queryKey: ['sender', 'saved-addresses'],
    queryFn: listSenderSavedAddresses,
    enabled: role === AppRole.SENDER,
    staleTime: 30_000,
  });
  const savedAddresses = savedAddressesQuery.data?.items ?? [];

  const cloneSource = useQuery({
    queryKey: ['sender', 'job', cloneFromId],
    queryFn: () => getSenderJob(cloneFromId!),
    enabled: Boolean(cloneFromId) && role === AppRole.SENDER,
  });
  const hydratedCloneRef = useRef(false);

  const [showAddressDetails, setShowAddressDetails] = useState(false);

  const senderOnboarding = useQuery({
    queryKey: ['sender', 'onboarding'],
    queryFn: getSenderOnboarding,
    enabled: role === AppRole.SENDER,
  });
  const regionsMeta = useQuery({
    queryKey: ['jobs', 'meta', 'regions'],
    queryFn: getRegionsMeta,
    enabled: canUsePublicPreviews,
    staleTime: 60_000,
  });
  const waitPolicyMeta = useQuery({
    queryKey: ['jobs', 'meta', 'wait-policy'],
    queryFn: getWaitPolicyMeta,
    enabled: canUsePublicPreviews,
    staleTime: 60_000,
  });
  const freeWaitPickupMinutes = waitPolicyMeta.data?.freeWaitPickupMinutes ?? 30;
  const freeWaitDropMinutes = waitPolicyMeta.data?.freeWaitDropMinutes ?? 60;
  const senderCompanyId = senderOnboarding.data?.company.id;
  const company = senderOnboarding.data?.company;
  const enabledStateCodes = useMemo(() => {
    const codes = regionsMeta.data?.enabledCodes;
    return codes && codes.length > 0 ? new Set(codes) : null;
  }, [regionsMeta.data?.enabledCodes]);
  const senderDefaultState = useMemo(() => {
    const candidate = (company?.homeRegionCode || company?.invoiceState || '').trim().toUpperCase();
    if (candidate && (!enabledStateCodes || enabledStateCodes.has(candidate))) {
      return candidate;
    }
    return regionsMeta.data?.enabledCodes?.[0] || candidate || 'VIC';
  }, [company?.homeRegionCode, company?.invoiceState, enabledStateCodes, regionsMeta.data?.enabledCodes]);
  const hasAbn = Boolean(company?.abn);
  const formattedCompanyAbn = useMemo(() => formatAbn(company?.abn), [company?.abn]);

  const [dgDocFilename, setDgDocFilename] = useState<string | null>(null);
  const [dgUploading, setDgUploading] = useState(false);

  const schema = z
    .object({
      pricingModel: z.enum(['PER_KM', 'HOURLY']),
      // Empty number inputs become NaN via valueAsNumber — map to undefined before z.number().
      distanceKm: z.preprocess((v) => {
        if (v === '' || v == null) return undefined;
        if (typeof v === 'number' && Number.isNaN(v)) return undefined;
        if (typeof v === 'string' && v.trim() === '') return undefined;
        const n = typeof v === 'number' ? v : Number(v);
        return Number.isFinite(n) ? n : undefined;
      }, z.number().positive().optional()),
      pickupAt: z
        .string()
        .trim()
        .regex(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
          t('validation.pickupAtRequired', {
            defaultValue: 'Choose a pickup date and time',
          }),
        ),
      dropoffWindowStart: z.string().trim().optional(),
      dropoffWindowEnd: z.string().trim().optional(),
      pickupAddressLine: z
        .string()
        .trim()
        .min(2, t('validation.pickupAddressRequired', { defaultValue: 'Enter pickup street address' })),
      pickupSuburb: z
        .string()
        .trim()
        .min(2, t('validation.pickupSuburbRequired', { defaultValue: 'Enter pickup suburb' })),
      pickupState: z.string().trim().min(2),
      pickupPostcode: z
        .string()
        .trim()
        .regex(/^\d{4}$/, t('validation.postcodeInvalid', { defaultValue: 'Enter a 4-digit postcode' })),
      pickupWeightKg: positiveNumberFromInputSchema(MAX_JOB_DEAD_WEIGHT_KG, {
        required: t('validation.weightPositive'),
        positive: t('validation.weightPositive'),
        max: t('validation.weightMax', { max: MAX_JOB_DEAD_WEIGHT_KG }),
      }),
      extraPickups: z.array(
        z.object({
          addressLine: z.string().trim(),
          suburb: z.string().trim(),
          state: z.string().trim(),
          postcode: z.string().trim(),
          weightKg: z.number().positive().max(MAX_JOB_DEAD_WEIGHT_KG).optional(),
        }),
      ),
      dropoffAddressLine: z
        .string()
        .trim()
        .min(2, t('validation.dropoffAddressRequired', { defaultValue: 'Enter dropoff street address' })),
      dropoffSuburb: z
        .string()
        .trim()
        .min(2, t('validation.dropoffSuburbRequired', { defaultValue: 'Enter dropoff suburb' })),
      dropoffState: z.string().trim().min(2),
      dropoffPostcode: z
        .string()
        .trim()
        .regex(/^\d{4}$/, t('validation.postcodeInvalid', { defaultValue: 'Enter a 4-digit postcode' })),
      dropoffWeightKg: positiveNumberFromInputSchema(MAX_JOB_DEAD_WEIGHT_KG, {
        required: t('validation.weightPositive'),
        positive: t('validation.weightPositive'),
        max: t('validation.weightMax', { max: MAX_JOB_DEAD_WEIGHT_KG }),
      }),
      extraDropoffs: z.array(
        z.object({
          addressLine: z.string().trim(),
          suburb: z.string().trim(),
          state: z.string().trim(),
          postcode: z.string().trim(),
          weightKg: z.number().positive().max(MAX_JOB_DEAD_WEIGHT_KG).optional(),
          receiverName: z.string().trim().optional(),
          receiverEmail: z.string().trim().optional(),
        }),
      ),
      deadWeightKg: positiveNumberFromInputSchema(MAX_JOB_DEAD_WEIGHT_KG, {
        required: t('validation.weightPositive'),
        positive: t('validation.weightPositive'),
        max: t('validation.weightMax', { max: MAX_JOB_DEAD_WEIGHT_KG }),
      }),
      lengthCm: positiveNumberFromInputSchema(MAX_JOB_LENGTH_CM, {
        required: t('validation.dimensionPositive'),
        positive: t('validation.dimensionPositive'),
        max: t('validation.lengthMax', { max: MAX_JOB_LENGTH_CM }),
      }),
      widthCm: positiveNumberFromInputSchema(MAX_JOB_WIDTH_CM, {
        required: t('validation.dimensionPositive'),
        positive: t('validation.dimensionPositive'),
        max: t('validation.widthMax', { max: MAX_JOB_WIDTH_CM }),
      }),
      heightCm: positiveNumberFromInputSchema(MAX_JOB_HEIGHT_CM, {
        required: t('validation.dimensionPositive'),
        positive: t('validation.dimensionPositive'),
        max: t('validation.heightMax', { max: MAX_JOB_HEIGHT_CM }),
      }),
      loadDg: z.boolean(),
      loadTypes: z.array(z.string()).min(1).max(2).default(['GENERAL']),
      loadTypeSubtypes: z.array(z.string()).default([]),
      minVehicleClass: z.string().optional(),
      dgDocumentId: z.string().uuid().nullable().optional(),
      receiverName: z.string().trim().min(1, t('validation.receiverNameRequired')),
      receiverEmail: z
        .string()
        .trim()
        .min(1, t('validation.receiverEmailRequired'))
        .email(t('validation.receiverEmailInvalid')),
      receiverPhone: requiredPhoneSchema(
        t('validation.receiverPhoneRequired', { defaultValue: 'Enter receiver phone number' }),
        t('validation.receiverPhoneInvalid', {
          defaultValue: 'Enter a valid Australian phone number (e.g. 04xx xxx xxx or +61...)',
        }),
      ),
      receiverAltEmail: z
        .string()
        .trim()
        .optional()
        .refine((v) => !v || z.string().email().safeParse(v).success, {
          message: t('validation.receiverEmailInvalid'),
        }),
      receiverAltPhone: optionalPhoneSchema(
        t('validation.receiverPhoneInvalid', {
          defaultValue: 'Enter a valid Australian phone number (e.g. 04xx xxx xxx or +61...)',
        }),
      ),
      siteManeuverability: z.enum(['TIGHT_STREET', 'STANDARD_INDUSTRIAL', 'WIDE_YARD']),
      siteFacility: z.enum(['RAISED_DOCK', 'GROUND_LEVEL', 'FORKLIFT_REQUIRED']),
      siteInductionUrl: z
        .string()
        .trim()
        .max(1000)
        .refine(
          (val) => {
            if (!val) return true;
            try {
              return new URL(val).protocol === 'https:';
            } catch {
              return false;
            }
          },
          {
            message: t('jobs.induction.invalidUrl', {
              defaultValue: 'Enter a valid https:// induction link.',
            }),
          },
        )
        .optional(),
      siteInductionNotes: z.string().trim().max(500).optional(),
      dropoffInductionUrl: z
        .string()
        .trim()
        .max(1000)
        .refine(
          (val) => {
            if (!val) return true;
            try {
              return new URL(val).protocol === 'https:';
            } catch {
              return false;
            }
          },
          {
            message: t('jobs.induction.invalidUrl', {
              defaultValue: 'Enter a valid https:// induction link.',
            }),
          },
        )
        .optional(),
      siteInductionMode: z.enum(['REQUIRED_AFTER_AWARD', 'SHORTLIST_FIRST']).optional(),
      siteInductionDeadlineHours: z.preprocess(
        (v) => (v === '' || v === null || (typeof v === 'number' && Number.isNaN(v)) ? undefined : v),
        z.coerce.number().int().min(1).max(168).optional(),
      ),
      siteDisclaimerAccepted: z.boolean().refine((value) => value === true, {
        message: t('validation.siteDisclaimerRequired'),
      }),
    })
    .superRefine((values, ctx) => {
      if (
        values.pricingModel === 'PER_KM' &&
        (values.distanceKm == null || !Number.isFinite(values.distanceKm) || values.distanceKm <= 0)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['distanceKm'],
          message: t('validation.distancePositive'),
        });
      }
      if (!isValidAuPostcodeForState(values.pickupPostcode, values.pickupState)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['pickupPostcode'],
          message: auPostcodeErrorForState(values.pickupState),
        });
      }
      if (!isValidAuPostcodeForState(values.dropoffPostcode, values.dropoffState)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dropoffPostcode'],
          message: auPostcodeErrorForState(values.dropoffState),
        });
      }
      if (
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(values.pickupAt) &&
        !isDatetimeLocalNotInPast(values.pickupAt, values.pickupState)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['pickupAt'],
          message: t('validation.pickupAtPast', {
            defaultValue: 'Pickup must be the current time or later.',
          }),
        });
      }
      const deadForChargeable = positiveWeightKg(
        values.pickupWeightKg,
        values.deadWeightKg,
        DEFAULT_STOP_WEIGHT_KG,
      );
      const chargeable = chargeableWeightKg({
        deadWeightKg: deadForChargeable,
        lengthCm: values.lengthCm,
        widthCm: values.widthCm,
        heightCm: values.heightCm,
      });
      if (isChargeableOverLimit(chargeable)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['pickupWeightKg'],
          message: t('validation.chargeableOverLimit', {
            kg: chargeable.toFixed(1),
            max: MAX_JOB_CHARGEABLE_WEIGHT_KG,
          }),
        });
      }
      const nonDgParents = (values.loadTypes ?? []).filter((c) => c !== 'DG');
      if (nonDgParents.length > 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['loadTypes'],
          message: t('validation.loadTypesOneParent', {
            defaultValue: 'Select at most one freight category (plus optional Dangerous Goods)',
          }),
        });
      }
      const missingSubtypeParents = parentsMissingRequiredSubtype(
        values.loadTypes ?? [],
        values.loadTypeSubtypes ?? [],
      );
      if (missingSubtypeParents.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['loadTypeSubtypes'],
          message: t('validation.loadTypeSubtypeRequired', {
            defaultValue: 'Select at least one sub-type for each selected load type.',
          }),
        });
      }
      if (
        !guest && // guests attach the DG document after registering (needs a company)
        (values.loadDg || values.loadTypes?.includes('DG')) &&
        !values.dgDocumentId
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dgDocumentId'],
          message: t('validation.dgDocumentRequired', {
            defaultValue: 'Please upload the Dangerous Goods (DG) document for this load',
          }),
        });
      }
      if (values.pricingModel === 'HOURLY') {
        values.extraPickups.forEach((p, idx) => {
          if (!p.addressLine || p.addressLine.length < 2) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['extraPickups', idx, 'addressLine'],
              message: t('validation.pickupAddressRequired', {
                defaultValue: `Enter pickup #${idx + 2} street address`,
              }),
            });
          }
          if (!p.suburb || p.suburb.length < 2) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['extraPickups', idx, 'suburb'],
              message: t('validation.pickupSuburbRequired', {
                defaultValue: `Enter pickup #${idx + 2} suburb`,
              }),
            });
          }
          const pState = p.state?.trim() || values.pickupState?.trim() || senderDefaultState;
          if (!isValidAuPostcodeForState(p.postcode, pState)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['extraPickups', idx, 'postcode'],
              message: auPostcodeErrorForState(pState),
            });
          }
        });

        values.extraDropoffs.forEach((d, idx) => {
          if (!d.addressLine || d.addressLine.length < 2) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['extraDropoffs', idx, 'addressLine'],
              message: t('validation.dropoffAddressRequired', {
                defaultValue: `Enter dropoff #${idx + 2} street address`,
              }),
            });
          }
          if (!d.suburb || d.suburb.length < 2) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['extraDropoffs', idx, 'suburb'],
              message: t('validation.dropoffSuburbRequired', {
                defaultValue: `Enter dropoff #${idx + 2} suburb`,
              }),
            });
          }
          const dState = d.state?.trim() || values.dropoffState?.trim() || senderDefaultState;
          if (!isValidAuPostcodeForState(d.postcode, dState)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['extraDropoffs', idx, 'postcode'],
              message: auPostcodeErrorForState(dState),
            });
          }
          if (
            d.receiverEmail &&
            !z.string().email().safeParse(d.receiverEmail).success
          ) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['extraDropoffs', idx, 'receiverEmail'],
              message: t('validation.receiverEmailInvalid'),
            });
          }
        });
      }
    });

  const initialStopDefaults = getStateStopDefaults(senderDefaultState);
  const form = useForm<JobCreateForm>({
    resolver: zodResolver(schema) as any,
    defaultValues: {
      pricingModel: 'PER_KM',
      distanceKm: undefined,
      pickupAt: defaultPickupDatetimeLocal(senderDefaultState),
      dropoffWindowStart: '',
      dropoffWindowEnd: '',
      pickupAddressLine: initialStopDefaults.pickupAddressLine,
      pickupSuburb: initialStopDefaults.pickupSuburb,
      pickupState: senderDefaultState,
      pickupPostcode: initialStopDefaults.pickupPostcode,
      pickupWeightKg: DEFAULT_STOP_WEIGHT_KG,
      extraPickups: [],
      dropoffAddressLine: initialStopDefaults.dropoffAddressLine,
      dropoffSuburb: initialStopDefaults.dropoffSuburb,
      dropoffState: senderDefaultState,
      dropoffPostcode: initialStopDefaults.dropoffPostcode,
      dropoffWeightKg: DEFAULT_STOP_WEIGHT_KG,
      extraDropoffs: [],
      deadWeightKg: DEFAULT_STOP_WEIGHT_KG,
      lengthCm: 120,
      widthCm: 80,
      heightCm: 80,
      loadDg: false,
      loadTypes: ['GENERAL'],
      loadTypeSubtypes: ensureDefaultSubtypesForParents(['GENERAL'], []),
      minVehicleClass: undefined,
      dgDocumentId: null,
      receiverName: '',
      receiverEmail: '',
      receiverPhone: '',
      receiverAltEmail: '',
      receiverAltPhone: '',
      siteManeuverability: 'STANDARD_INDUSTRIAL',
      siteFacility: 'GROUND_LEVEL',
      siteInductionUrl: '',
      siteInductionNotes: '',
      siteInductionMode: 'REQUIRED_AFTER_AWARD',
      siteInductionDeadlineHours: 24,
      siteDisclaimerAccepted: false,
    },
  });

  const extraPickupsArray = useFieldArray({
    control: form.control,
    name: 'extraPickups',
  });

  const extraDropoffsArray = useFieldArray({
    control: form.control,
    name: 'extraDropoffs',
  });

  const existing = useQuery({
    queryKey: ['jobs', jobId],
    queryFn: () => getSenderJob(jobId),
    enabled: isEdit && role === AppRole.SENDER && Boolean(jobId),
  });

  const savedSiteInductionsQuery = useQuery({
    queryKey: ['jobs', 'site-inductions'],
    queryFn: () => listSenderSiteInductions(),
    enabled: role === AppRole.SENDER,
    staleTime: 60_000,
  });
  const savedSiteInductions = savedSiteInductionsQuery.data?.items ?? [];

  const watchedPickupAddr = form.watch('pickupAddressLine');
  const watchedPickupSuburb = form.watch('pickupSuburb');
  const watchedPickupState = form.watch('pickupState');
  const watchedPickupPostcode = form.watch('pickupPostcode');
  const watchedInductionUrl = form.watch('siteInductionUrl');

  useEffect(() => {
    if (savedSiteInductions.length === 0) return;
    if (watchedInductionUrl?.trim()) return;
    const keyParts = [
      watchedPickupAddr,
      watchedPickupSuburb,
      watchedPickupState,
      watchedPickupPostcode,
    ]
      .map((p) => (p ?? '').trim().toLowerCase().replace(/\s+/g, ' '))
      .filter(Boolean);
    if (keyParts.length < 2) return;
    const candidateKey = keyParts.join('|');
    const matched = savedSiteInductions.find((s) => s.siteKey === candidateKey);
    if (!matched) return;
    form.setValue('siteInductionUrl', matched.inductionUrl, { shouldDirty: false });
    form.setValue('siteInductionNotes', matched.inductionNotes ?? '', { shouldDirty: false });
    form.setValue('siteInductionMode', matched.defaultMode ?? 'REQUIRED_AFTER_AWARD', {
      shouldDirty: false,
    });
    form.setValue('siteInductionDeadlineHours', matched.defaultDeadlineHours ?? 24, {
      shouldDirty: false,
    });
  }, [
    savedSiteInductions,
    watchedPickupAddr,
    watchedPickupSuburb,
    watchedPickupState,
    watchedPickupPostcode,
    watchedInductionUrl,
    form,
  ]);

  const lastSuggestedKm = useRef<number | null>(null);
  const [suggestedKm, setSuggestedKm] = useState<number | null>(null);
  const [routeSuggestStatus, setRouteSuggestStatus] = useState<
    'idle' | 'loading' | 'ok' | 'error'
  >('idle');
  const routeSuggestPromise = useRef<Promise<JobRouteEstimate | null> | null>(null);
  const [routeEstimate, setRouteEstimate] = useState<JobRouteEstimate | null>(null);
  const [routePreviewStops, setRoutePreviewStops] = useState<MapStopPin[]>([]);
  const [stopCoords, setStopCoords] = useState<StopCoordsMap>({});
  const [pinRevision, setPinRevision] = useState(0);
  const stopCoordsRef = useRef<StopCoordsMap>({});
  stopCoordsRef.current = stopCoords;
  const setPinnedStopCoord = (
    stopKey: string,
    coords: { lat: number; lng: number },
    addressKey: string,
  ) => {
    setStopCoords((prev) => {
      const next = {
        ...prev,
        [stopKey]: { lat: coords.lat, lng: coords.lng, addressKey, pinned: true },
      };
      stopCoordsRef.current = next;
      return next;
    });
    setPinRevision((r) => r + 1);
  };
  const pricingManuallySelectedRef = useRef(isEdit);
  const [showManualDistance, setShowManualDistance] = useState(false);
  const [presetQty, setPresetQty] = useState<number | ''>(1);
  const [presetUnitKg, setPresetUnitKg] = useState<number | ''>('');
  const hydratedEdit = useRef(false);

  useEffect(() => {
    if (!existing.data) return;
    if (existing.data.editability?.mode === 'NONE') {
      toast.warn(existing.data.editability.reason || t('jobs.editNotAllowed'));
      navigate(`/jobs/${jobId}`, { replace: true });
      return;
    }
    if (existing.data.editability?.mode === 'RECEIVER') {
      navigate(`/jobs/${jobId}/edit`, { replace: true });
      return;
    }
    const savedKm = Number(existing.data.route.distanceKm);
    const pickupStops = (existing.data.stops ?? []).filter((s) => s.stopType === 'PICKUP');
    const pickupStop = pickupStops[0];
    const resolvedPickupState = pickupStop?.state || senderDefaultState;
    const pickupDefaults = getStateStopDefaults(resolvedPickupState);
    const jobDead = Number(existing.data.deadWeightKg) || 800;
    const remainingPickups = pickupStops.slice(1).map((s) => ({
      addressLine: s.addressLine || '',
      suburb: s.suburb || '',
      state: s.state || resolvedPickupState,
      postcode: s.postcode || '',
      weightKg: Number(s.weightKg) > 0 ? Number(s.weightKg) : jobDead,
    }));
    const dropoffStops = (existing.data.stops ?? []).filter((s) => s.stopType === 'DROPOFF');
    const drop1 = dropoffStops[0];
    const resolvedDropoffState = drop1?.state || resolvedPickupState;
    const dropoffDefaults = getStateStopDefaults(resolvedDropoffState);
    const remainingDropoffs = dropoffStops.slice(1).map((s) => ({
      addressLine: s.addressLine || '',
      suburb: s.suburb || '',
      state: s.state || resolvedDropoffState,
      postcode: s.postcode || '',
      weightKg: Number(s.weightKg) > 0 ? Number(s.weightKg) : jobDead,
      receiverName: s.receiverName || '',
      receiverEmail: s.receiverEmail || '',
    }));

    if (existing.data.dgDocumentFilename) {
      setDgDocFilename(existing.data.dgDocumentFilename);
    }

    form.reset({
      pricingModel: existing.data.pricingModel === 'HOURLY' ? 'HOURLY' : 'PER_KM',
      distanceKm: Number.isFinite(savedKm) && savedKm > 0 ? savedKm : undefined,
      pickupAt: existing.data.pickupAt
        ? toDatetimeLocalValue(existing.data.pickupAt, resolvedPickupState)
        : defaultPickupDatetimeLocal(resolvedPickupState),
      dropoffWindowStart: existing.data.dropoffWindowStart ?? '',
      dropoffWindowEnd: existing.data.dropoffWindowEnd ?? '',
      pickupAddressLine: pickupStop?.addressLine || pickupDefaults.pickupAddressLine,
      pickupSuburb: pickupStop?.suburb || pickupDefaults.pickupSuburb,
      pickupState: resolvedPickupState,
      pickupPostcode: pickupStop?.postcode || pickupDefaults.pickupPostcode,
      pickupWeightKg:
        Number(pickupStop?.weightKg) > 0 ? Number(pickupStop?.weightKg) : jobDead,
      extraPickups: remainingPickups,
      dropoffAddressLine: drop1?.addressLine || dropoffDefaults.dropoffAddressLine,
      dropoffSuburb: drop1?.suburb || dropoffDefaults.dropoffSuburb,
      dropoffState: resolvedDropoffState,
      dropoffPostcode: drop1?.postcode || dropoffDefaults.dropoffPostcode,
      dropoffWeightKg:
        Number(drop1?.weightKg) > 0 ? Number(drop1?.weightKg) : jobDead,
      extraDropoffs: remainingDropoffs,
      deadWeightKg: jobDead,
      lengthCm: Number(existing.data.lengthCm) || 120,
      widthCm: Number(existing.data.widthCm) || 80,
      heightCm: Number(existing.data.heightCm) || 80,
      loadDg: Boolean(existing.data.requiresDg),
      loadTypes: normalizeLoadTypesSelection(
        Array.isArray(existing.data.loadTypes) && existing.data.loadTypes.length > 0
          ? existing.data.loadTypes
          : ['GENERAL'],
      ),
      loadTypeSubtypes: ensureDefaultSubtypesForParents(
        normalizeLoadTypesSelection(
          Array.isArray(existing.data.loadTypes) && existing.data.loadTypes.length > 0
            ? existing.data.loadTypes
            : ['GENERAL'],
        ),
        Array.isArray(existing.data.loadTypeSubtypes) ? existing.data.loadTypeSubtypes : [],
      ),
      minVehicleClass: existing.data.minVehicleClass || undefined,
      requiredTrailerBodyType: (existing.data.requiredTrailerBodyType ?? '') as '' | TrailerBodyType,
      requiresMezzanineFloor: Boolean(existing.data.requiresMezzanineFloor),
      dgDocumentId: existing.data.dgDocumentId ?? null,
      receiverName: existing.data.receiverName || '',
      receiverEmail: existing.data.receiverEmail || '',
      receiverPhone: existing.data.receiverPhone || '',
      receiverAltEmail: existing.data.receiverAltEmail || '',
      receiverAltPhone: existing.data.receiverAltPhone || '',
      siteManeuverability: normalizeManeuverability(existing.data.siteManeuverability),
      siteFacility: normalizeFacility(existing.data.siteFacility),
      siteInductionUrl: existing.data.siteInductionUrl ?? '',
      siteInductionNotes: existing.data.siteInductionNotes ?? '',
      siteInductionMode: existing.data.siteInductionMode ?? 'REQUIRED_AFTER_AWARD',
      siteInductionDeadlineHours: existing.data.siteInductionDeadlineHours ?? 24,
      siteDisclaimerAccepted: true,
    });
    if (Number.isFinite(savedKm) && savedKm > 0) {
      lastSuggestedKm.current = savedKm;
      setSuggestedKm(savedKm);
    }
    const hydratedCoords = hydrateStopCoordsFromStops(
      pickupStops,
      dropoffStops,
      resolvedPickupState,
      resolvedDropoffState,
    );
    if (Object.keys(hydratedCoords).length > 0) {
      stopCoordsRef.current = hydratedCoords;
      setStopCoords(hydratedCoords);
    }
    hydratedEdit.current = true;
    // Prefill once when draft job loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional one-shot hydrate
  }, [existing.data]);

  useEffect(() => {
    if (!cloneSource.data || hydratedCloneRef.current) return;
    const src = cloneSource.data;
    const savedKm = Number(src.route.distanceKm);
    const pickupStops = (src.stops ?? []).filter((s) => s.stopType === 'PICKUP');
    const pickupStop = pickupStops[0];
    const resolvedPickupState = pickupStop?.state || senderDefaultState;
    const pickupDefaults = getStateStopDefaults(resolvedPickupState);
    const jobDead = Number(src.deadWeightKg) || 800;
    const remainingPickups = pickupStops.slice(1).map((s) => ({
      addressLine: s.addressLine || '',
      suburb: s.suburb || '',
      state: s.state || resolvedPickupState,
      postcode: s.postcode || '',
      weightKg: Number(s.weightKg) > 0 ? Number(s.weightKg) : jobDead,
    }));
    const dropoffStops = (src.stops ?? []).filter((s) => s.stopType === 'DROPOFF');
    const drop1 = dropoffStops[0];
    const resolvedDropoffState = drop1?.state || resolvedPickupState;
    const dropoffDefaults = getStateStopDefaults(resolvedDropoffState);
    const remainingDropoffs = dropoffStops.slice(1).map((s) => ({
      addressLine: s.addressLine || '',
      suburb: s.suburb || '',
      state: s.state || resolvedDropoffState,
      postcode: s.postcode || '',
      weightKg: Number(s.weightKg) > 0 ? Number(s.weightKg) : jobDead,
      receiverName: s.receiverName || '',
      receiverEmail: s.receiverEmail || '',
    }));

    pricingManuallySelectedRef.current = true;
    form.reset({
      pricingModel: src.pricingModel === 'HOURLY' ? 'HOURLY' : 'PER_KM',
      distanceKm: Number.isFinite(savedKm) && savedKm > 0 ? savedKm : undefined,
      pickupAt: defaultPickupDatetimeLocal(resolvedPickupState),
      dropoffWindowStart: src.dropoffWindowStart ?? '',
      dropoffWindowEnd: src.dropoffWindowEnd ?? '',
      pickupAddressLine: pickupStop?.addressLine || pickupDefaults.pickupAddressLine,
      pickupSuburb: pickupStop?.suburb || pickupDefaults.pickupSuburb,
      pickupState: resolvedPickupState,
      pickupPostcode: pickupStop?.postcode || pickupDefaults.pickupPostcode,
      pickupWeightKg: Number(pickupStop?.weightKg) > 0 ? Number(pickupStop?.weightKg) : jobDead,
      extraPickups: remainingPickups,
      dropoffAddressLine: drop1?.addressLine || dropoffDefaults.dropoffAddressLine,
      dropoffSuburb: drop1?.suburb || dropoffDefaults.dropoffSuburb,
      dropoffState: resolvedDropoffState,
      dropoffPostcode: drop1?.postcode || dropoffDefaults.dropoffPostcode,
      dropoffWeightKg: Number(drop1?.weightKg) > 0 ? Number(drop1?.weightKg) : jobDead,
      extraDropoffs: remainingDropoffs,
      deadWeightKg: jobDead,
      lengthCm: Number(src.lengthCm) || 120,
      widthCm: Number(src.widthCm) || 80,
      heightCm: Number(src.heightCm) || 80,
      loadDg: Boolean(src.requiresDg),
      loadTypes: normalizeLoadTypesSelection(
        Array.isArray(src.loadTypes) && src.loadTypes.length > 0 ? src.loadTypes : ['GENERAL'],
      ),
      loadTypeSubtypes: ensureDefaultSubtypesForParents(
        normalizeLoadTypesSelection(
          Array.isArray(src.loadTypes) && src.loadTypes.length > 0 ? src.loadTypes : ['GENERAL'],
        ),
        Array.isArray(src.loadTypeSubtypes) ? src.loadTypeSubtypes : [],
      ),
      minVehicleClass: src.minVehicleClass || undefined,
      requiredTrailerBodyType: (src.requiredTrailerBodyType ?? '') as '' | TrailerBodyType,
      requiresMezzanineFloor: Boolean(src.requiresMezzanineFloor),
      dgDocumentId: null,
      receiverName: src.receiverName || '',
      receiverEmail: src.receiverEmail || '',
      receiverPhone: src.receiverPhone || '',
      receiverAltEmail: src.receiverAltEmail || '',
      receiverAltPhone: src.receiverAltPhone || '',
      siteManeuverability: normalizeManeuverability(src.siteManeuverability),
      siteFacility: normalizeFacility(src.siteFacility),
      siteInductionUrl: src.siteInductionUrl ?? '',
      siteInductionNotes: src.siteInductionNotes ?? '',
      siteInductionMode: src.siteInductionMode ?? 'REQUIRED_AFTER_AWARD',
      siteInductionDeadlineHours: src.siteInductionDeadlineHours ?? 24,
      siteDisclaimerAccepted: false,
    });
    if (Number.isFinite(savedKm) && savedKm > 0) {
      lastSuggestedKm.current = savedKm;
      setSuggestedKm(savedKm);
    }
    const hydratedCloneCoords = hydrateStopCoordsFromStops(
      pickupStops,
      dropoffStops,
      resolvedPickupState,
      resolvedDropoffState,
    );
    if (Object.keys(hydratedCloneCoords).length > 0) {
      stopCoordsRef.current = hydratedCloneCoords;
      setStopCoords(hydratedCloneCoords);
      setPinRevision((r) => r + 1);
    }
    hydratedCloneRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional one-shot clone hydrate
  }, [cloneSource.data]);

  const pricingModel = form.watch('pricingModel');
  const pickupAt = form.watch('pickupAt');
  const pickupAddressLine = form.watch('pickupAddressLine');
  const pickupSuburb = form.watch('pickupSuburb');
  const pickupState = form.watch('pickupState');
  const pickupPostcode = form.watch('pickupPostcode');
  const pickupWeightKg = form.watch('pickupWeightKg');
  const extraPickups = form.watch('extraPickups');
  const dropoffAddressLine = form.watch('dropoffAddressLine');
  const dropoffSuburb = form.watch('dropoffSuburb');
  const dropoffState = form.watch('dropoffState');
  const dropoffPostcode = form.watch('dropoffPostcode');
  const dropoffWeightKg = form.watch('dropoffWeightKg');
  const extraDropoffs = form.watch('extraDropoffs');
  const receiverName = form.watch('receiverName');
  const receiverEmail = form.watch('receiverEmail');
  const receiverPhone = form.watch('receiverPhone');
  const receiverAltEmail = form.watch('receiverAltEmail');
  const receiverAltPhone = form.watch('receiverAltPhone');
  const deadWeightKg = form.watch('deadWeightKg');
  const lengthCm = form.watch('lengthCm');
  const widthCm = form.watch('widthCm');
  const heightCm = form.watch('heightCm');
  const distanceKm = form.watch('distanceKm');
  const loadTypes = form.watch('loadTypes') ?? ['GENERAL'];
  const loadTypeSubtypes = form.watch('loadTypeSubtypes') ?? [];
  const minVehicleClass = form.watch('minVehicleClass');
  const requiredTrailerBodyType = form.watch('requiredTrailerBodyType') ?? '';
  const requiresMezzanineFloor = Boolean(form.watch('requiresMezzanineFloor'));
  const dgDocumentId = form.watch('dgDocumentId');

  const floorPreviewInput = useMemo(() => {
    const vehicleClassCode =
      (routeEstimate?.pricingVehicleClass || minVehicleClass || '').trim() || null;
    if (!vehicleClassCode) return null;
    const requiresDg = loadTypes.includes('DG');
    const requiresReefer = loadTypes.includes('REEFER');
    const atIso = (() => {
      try {
        if (!pickupAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(pickupAt)) return null;
        return fromDatetimeLocalValue(pickupAt, pickupState || undefined);
      } catch {
        return null;
      }
    })();
    return {
      vehicleClassCode,
      pricingModel: pricingModel as 'PER_KM' | 'HOURLY',
      distanceKm:
        pricingModel === 'PER_KM' && Number.isFinite(distanceKm) && (distanceKm as number) > 0
          ? Number(distanceKm)
          : routeEstimate?.distanceKm ?? null,
      billableHours:
        pricingModel === 'HOURLY'
          ? routeEstimate?.billableHours ?? routeEstimate?.minBillableHours ?? 4
          : null,
      at: atIso,
      pickupState: pickupState?.trim() ? pickupState.trim().toUpperCase() : null,
      requiresDg,
      requiresReefer,
      requiresMezzanineFloor:
        isTrailerEquipmentClass(vehicleClassCode) && requiresMezzanineFloor,
      bodyCode: requiresReefer
        ? ('REEFER' as const)
        : requiresDg
          ? ('DG' as const)
          : isTrailerEquipmentClass(vehicleClassCode) && requiresMezzanineFloor
            ? ('MEZZANINE' as const)
            : ('DRY' as const),
      backhaul: false,
    };
  }, [
    routeEstimate?.pricingVehicleClass,
    routeEstimate?.distanceKm,
    routeEstimate?.billableHours,
    routeEstimate?.minBillableHours,
    minVehicleClass,
    requiresMezzanineFloor,
    pricingModel,
    distanceKm,
    pickupAt,
    pickupState,
    loadTypes,
  ]);

  const floorPreviewQuery = useRateFloorPreview(floorPreviewInput, {
    enabled: canUsePublicPreviews && Boolean(floorPreviewInput),
    guest,
  });

  const extraStopsSignature = JSON.stringify({
    extraPickups: (extraPickups ?? []).map((p) => [p.state, p.postcode, p.suburb, p.addressLine]),
    extraDropoffs: (extraDropoffs ?? []).map((d) => [d.state, d.postcode, d.suburb, d.addressLine]),
  });

  useEffect(() => {
    if (isEdit) return;
    const isPresetPickup = Object.values(STATE_STOP_DEFAULTS).some(
      (d) =>
        d.pickupAddressLine === form.getValues('pickupAddressLine') &&
        d.pickupSuburb === form.getValues('pickupSuburb') &&
        d.pickupPostcode === form.getValues('pickupPostcode'),
    );
    if (!form.formState.dirtyFields.pickupState && isPresetPickup) {
      const def = getStateStopDefaults(senderDefaultState);
      form.setValue('pickupState', senderDefaultState);
      form.setValue('pickupAddressLine', def.pickupAddressLine);
      form.setValue('pickupSuburb', def.pickupSuburb);
      form.setValue('pickupPostcode', def.pickupPostcode);
    }
    const isPresetDropoff = Object.values(STATE_STOP_DEFAULTS).some(
      (d) =>
        d.dropoffAddressLine === form.getValues('dropoffAddressLine') &&
        d.dropoffSuburb === form.getValues('dropoffSuburb') &&
        d.dropoffPostcode === form.getValues('dropoffPostcode'),
    );
    if (!form.formState.dirtyFields.dropoffState && isPresetDropoff) {
      const def = getStateStopDefaults(senderDefaultState);
      form.setValue('dropoffState', senderDefaultState);
      form.setValue('dropoffAddressLine', def.dropoffAddressLine);
      form.setValue('dropoffSuburb', def.dropoffSuburb);
      form.setValue('dropoffPostcode', def.dropoffPostcode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync initial default state when sender profile or regions load
  }, [senderDefaultState, isEdit]);

  useEffect(() => {
    if (isEdit || !pickupState) return;
    const isPresetPickup = Object.values(STATE_STOP_DEFAULTS).some(
      (d) =>
        d.pickupAddressLine === form.getValues('pickupAddressLine') &&
        d.pickupSuburb === form.getValues('pickupSuburb') &&
        d.pickupPostcode === form.getValues('pickupPostcode'),
    );
    if (isPresetPickup) {
      const def = getStateStopDefaults(pickupState);
      form.setValue('pickupAddressLine', def.pickupAddressLine, { shouldValidate: true });
      form.setValue('pickupSuburb', def.pickupSuburb, { shouldValidate: true });
      form.setValue('pickupPostcode', def.pickupPostcode, { shouldValidate: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- update untouched default pickup fields when state changes
  }, [pickupState, isEdit]);

  useEffect(() => {
    if (isEdit || !dropoffState) return;
    const isPresetDropoff = Object.values(STATE_STOP_DEFAULTS).some(
      (d) =>
        d.dropoffAddressLine === form.getValues('dropoffAddressLine') &&
        d.dropoffSuburb === form.getValues('dropoffSuburb') &&
        d.dropoffPostcode === form.getValues('dropoffPostcode'),
    );
    if (isPresetDropoff) {
      const def = getStateStopDefaults(dropoffState);
      form.setValue('dropoffAddressLine', def.dropoffAddressLine, { shouldValidate: true });
      form.setValue('dropoffSuburb', def.dropoffSuburb, { shouldValidate: true });
      form.setValue('dropoffPostcode', def.dropoffPostcode, { shouldValidate: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- update untouched default dropoff fields when state changes
  }, [dropoffState, isEdit]);

  useEffect(() => {
    if (!canUsePublicPreviews) return;
    if (isEdit && !hydratedEdit.current) return;
    let cancelled = false;
    setRouteSuggestStatus('loading');

    const runPreview = async (): Promise<JobRouteEstimate | null> => {
      const currentMap: StopCoordsMap = { ...stopCoordsRef.current };
      const pState = pickupState?.trim() || 'VIC';
      const pDefaults = getStateStopDefaults(pState);
      const pPostcode = pickupPostcode?.trim() || pDefaults.pickupPostcode;
      const pSuburb = pickupSuburb?.trim() || pDefaults.pickupSuburb;
      const dState = dropoffState?.trim() || pState;
      const dDefaults = getStateStopDefaults(dState);
      const dPostcode = dropoffPostcode?.trim() || dDefaults.dropoffPostcode;
      const dSuburb = dropoffSuburb?.trim() || dDefaults.dropoffSuburb;

      const stopsToResolve: Array<{
        key: string;
        state: string;
        postcode: string;
        suburb: string;
      }> = [
        { key: 'pickup', state: pState, postcode: pPostcode, suburb: pSuburb },
        { key: 'dropoff', state: dState, postcode: dPostcode, suburb: dSuburb },
      ];

      if (pricingModel === 'HOURLY' && Array.isArray(extraPickups)) {
        extraPickups.forEach((p, idx) => {
          if (!p.addressLine?.trim() && !p.suburb?.trim()) return;
          const st = p.state?.trim() || pState;
          const def = getStateStopDefaults(st);
          stopsToResolve.push({
            key: `extra-pickup-${idx}`,
            state: st,
            postcode: p.postcode?.trim() || def.pickupPostcode,
            suburb: p.suburb?.trim() || def.pickupSuburb,
          });
        });
      }
      if (pricingModel === 'HOURLY' && Array.isArray(extraDropoffs)) {
        extraDropoffs.forEach((d, idx) => {
          if (!d.addressLine?.trim() && !d.suburb?.trim()) return;
          const st = d.state?.trim() || dState;
          const def = getStateStopDefaults(st);
          stopsToResolve.push({
            key: `extra-dropoff-${idx}`,
            state: st,
            postcode: d.postcode?.trim() || def.dropoffPostcode,
            suburb: d.suburb?.trim() || def.dropoffSuburb,
          });
        });
      }

      let mapChanged = false;
      await Promise.all(
        stopsToResolve.map(async (item) => {
          const addrKey = makeStopAddressKey(item.state, item.postcode, item.suburb);
          const existingCoord = currentMap[item.key];
          if (existingCoord && existingCoord.addressKey === addrKey) {
            return;
          }
          const pt = await resolveLocalityCached(item.state, item.postcode, item.suburb);
          currentMap[item.key] = { lat: pt.lat, lng: pt.lng, addressKey: addrKey, pinned: false };
          mapChanged = true;
        }),
      );
      if (cancelled) return null;
      if (mapChanged) {
        stopCoordsRef.current = currentMap;
        setStopCoords(currentMap);
      }

      const stops = buildStopsFromForm(
        {
          pricingModel,
          pickupAddressLine,
          pickupSuburb,
          pickupState,
          pickupPostcode,
          pickupWeightKg,
          extraPickups: extraPickups ?? [],
          dropoffAddressLine,
          dropoffSuburb,
          dropoffState,
          dropoffPostcode,
          dropoffWeightKg,
          extraDropoffs: extraDropoffs ?? [],
          deadWeightKg,
          receiverName: receiverName.trim() || 'Receiver',
          receiverEmail: receiverEmail.trim() || 'receiver@example.com',
        },
        currentMap,
      );

      const stopIds: string[] = ['pickup'];
      if (pricingModel === 'HOURLY' && Array.isArray(extraPickups)) {
        extraPickups.forEach((p, idx) => {
          if (p.addressLine?.trim() || p.suburb?.trim()) stopIds.push(`extra-pickup-${idx}`);
        });
      }
      stopIds.push('dropoff');
      if (pricingModel === 'HOURLY' && Array.isArray(extraDropoffs)) {
        extraDropoffs.forEach((d, idx) => {
          if (d.addressLine?.trim() || d.suburb?.trim()) stopIds.push(`extra-dropoff-${idx}`);
        });
      }

      const route = await previewJobRoute(
        {
          pricingModel,
          stops,
          vehicleClass: minVehicleClass || undefined,
          requiresDg: loadTypes.includes('DG'),
        },
        { guest },
      );
      if (cancelled) return null;
      setRouteEstimate(route);
      setRoutePreviewStops(
        stops
          .filter(
            (s): s is typeof s & { lat: number; lng: number } =>
              typeof s.lat === 'number' && typeof s.lng === 'number',
          )
          .map((s, idx) => ({
            id: stopIds[idx],
            sequence: s.sequence,
            stopType: s.stopType,
            suburb: s.suburb ?? null,
            label: s.addressLine ?? null,
            lat: s.lat,
            lng: s.lng,
          })),
      );
      setSuggestedKm(route.distanceKm);
      setRouteSuggestStatus('ok');
      if (route.routeSource === 'valhalla') {
        setShowManualDistance(false);
      }
      if (
        !isEdit &&
        !pricingManuallySelectedRef.current &&
        route.recommendedPricingModel &&
        route.recommendedPricingModel !== pricingModel
      ) {
        form.setValue('pricingModel', route.recommendedPricingModel, { shouldValidate: true });
      }
      const current = form.getValues('distanceKm');
      const last = lastSuggestedKm.current;
      const isEmpty = current == null || !Number.isFinite(current) || current <= 0;
      const matchesLastSuggestion = last != null && current === last;
      if (route.routeSource === 'valhalla' || isEmpty || matchesLastSuggestion) {
        form.setValue('distanceKm', route.distanceKm, { shouldValidate: true });
      }
      lastSuggestedKm.current = route.distanceKm;
      return route;
    };

    const request = runPreview().catch(() => {
      if (cancelled) return null;
      setRouteSuggestStatus('error');
      setRoutePreviewStops([]);
      setRouteEstimate((prev) => (prev ? { ...prev, encodedPolyline: null } : null));
      return null;
    });
    routeSuggestPromise.current = request;
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- suggest from pricing + stop geography
  }, [
    pricingModel,
    pickupState,
    pickupPostcode,
    pickupSuburb,
    dropoffState,
    dropoffPostcode,
    dropoffSuburb,
    extraStopsSignature,
    isEdit,
    role,
    minVehicleClass,
    loadTypes.includes('DG'),
    pinRevision,
  ]);

  const handleDgUpload = async (file: File) => {
    if (!senderCompanyId) {
      toast.error(t('jobs.senderCompanyMissing', { defaultValue: 'Sender profile not loaded yet.' }));
      return;
    }
    setDgUploading(true);
    try {
      const uploaded = await uploadAndConfirmDocument({
        companyId: senderCompanyId,
        docType: 'DG_LICENCE',
        file,
        filenameFallback: 'dg-declaration',
      });
      form.setValue('dgDocumentId', uploaded.id, {
        shouldValidate: true,
        shouldDirty: true,
      });
      setDgDocFilename(file.name);
      toast.success(
        t('jobs.dgDocUploaded', {
          defaultValue: 'Dangerous Goods document uploaded.',
        }),
      );
    } catch (err) {
      toast.error(getErrorDetail(err));
    } finally {
      setDgUploading(false);
    }
  };

  const hasExtraStops =
    extraPickupsArray.fields.length > 0 || extraDropoffsArray.fields.length > 0;
  const isMultiStop = pricingModel === 'HOURLY' && hasExtraStops;
  const liveLoadProfile = useMemo(() => buildStopLoadProfile([]), []);
  const effectiveDistanceKm =
    routeEstimate?.distanceKm ??
    (Number.isFinite(distanceKm) && (distanceKm as number) > 0 ? Number(distanceKm) : null);
  const isMultiStopLockedHourly = hasExtraStops;
  const isLinehaulLockedPerKm =
    !hasExtraStops && effectiveDistanceKm != null && effectiveDistanceKm > LINEHAUL_LOCK_KM;

  // Option A guardrails: lock multi-stop → HOURLY and long linehaul (> 250 km) → PER_KM.
  useEffect(() => {
    if (isMultiStopLockedHourly && pricingModel !== 'HOURLY') {
      form.setValue('pricingModel', 'HOURLY', { shouldValidate: true });
    } else if (isLinehaulLockedPerKm && pricingModel !== 'PER_KM') {
      form.setValue('pricingModel', 'PER_KM', { shouldValidate: true });
    }
  }, [isMultiStopLockedHourly, isLinehaulLockedPerKm, pricingModel, form]);

  // Keep total cargo weight synced across job-level weight fields.
  const applySingleStopWeight = (totalKg: number) => {
    form.setValue('dropoffWeightKg', totalKg, { shouldValidate: false, shouldDirty: true });
    form.setValue('deadWeightKg', totalKg, { shouldValidate: false });
    form.setValue('pickupWeightKg', totalKg, { shouldValidate: true, shouldDirty: true });
  };

  useEffect(() => {
    if (typeof pickupWeightKg === 'number' && Number.isFinite(pickupWeightKg) && pickupWeightKg > 0) {
      if (form.getValues('dropoffWeightKg') !== pickupWeightKg) {
        form.setValue('dropoffWeightKg', pickupWeightKg, { shouldValidate: false });
      }
      if (form.getValues('deadWeightKg') !== pickupWeightKg) {
        form.setValue('deadWeightKg', pickupWeightKg, { shouldValidate: false });
      }
    }
  }, [pickupWeightKg, form]);

  const cargoForRecommend = {
    deadWeightKg:
      typeof pickupWeightKg === 'number' && Number.isFinite(pickupWeightKg) && pickupWeightKg > 0
        ? pickupWeightKg
        : Number(deadWeightKg) || 0,
    lengthCm: Number(lengthCm) || 0,
    widthCm: Number(widthCm) || 0,
    heightCm: Number(heightCm) || 0,
    peakOnboardKg: undefined,
  };
  const localVolumetricKg =
    cargoForRecommend.lengthCm > 0 &&
    cargoForRecommend.widthCm > 0 &&
    cargoForRecommend.heightCm > 0
      ? (cargoForRecommend.lengthCm * cargoForRecommend.widthCm * cargoForRecommend.heightCm) / 4000
      : 0;
  const localChargeable =
    cargoForRecommend.deadWeightKg > 0 &&
    cargoForRecommend.lengthCm > 0 &&
    cargoForRecommend.widthCm > 0 &&
    cargoForRecommend.heightCm > 0
      ? chargeableWeightKg(cargoForRecommend)
      : null;
  const localClassWeightKg =
    cargoForRecommend.deadWeightKg > 0 &&
    cargoForRecommend.lengthCm > 0 &&
    cargoForRecommend.widthCm > 0 &&
    cargoForRecommend.heightCm > 0
      ? classWeightKgFromProfile(liveLoadProfile, localVolumetricKg, cargoForRecommend.deadWeightKg)
      : null;
  const cargoOverLimit =
    localChargeable != null && isChargeableOverLimit(localChargeable);

  useEffect(() => {
    if (liveLoadProfile.ok && !cargoOverLimit && form.formState.errors.pickupWeightKg?.type === 'manual') {
      form.clearErrors('pickupWeightKg');
    }
    if (!cargoOverLimit && form.formState.errors.deadWeightKg?.type === 'manual') {
      form.clearErrors('deadWeightKg');
    }
  }, [liveLoadProfile.ok, cargoOverLimit, form]);

  const recommend = useQuery({
    queryKey: [
      'jobs',
      'recommend',
      cargoForRecommend.deadWeightKg,
      cargoForRecommend.peakOnboardKg,
      lengthCm,
      widthCm,
      heightCm,
    ],
    queryFn: () => recommendVehicle(cargoForRecommend),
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
  });

  const vehicleClassesMeta = useQuery({
    queryKey: ['jobs', 'meta', 'vehicle-classes'],
    queryFn: () => getVehicleClassesMeta(),
    enabled: canUsePublicPreviews,
    staleTime: 60_000,
  });

  const vehicleSpecs = useMemo(() => {
    const classes = vehicleClassesMeta.data?.classes;
    if (!classes || classes.length === 0) return CLOX_VEHICLE_SPECS;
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
            `Up to ${(c.maxChargeableWeightKg / 1000).toFixed(1)}t`,
          rank: c.rank,
          maxChargeableWeightKg: c.maxChargeableWeightKg,
          maxLengthCm: c.maxLengthCm,
          maxWidthCm: c.maxWidthCm,
          maxHeightCm: c.maxHeightCm,
          minLicence: c.minLicenceClass || def?.minLicence || 'C',
        };
      });
  }, [vehicleClassesMeta.data?.classes]);

  const vehicleRankMap = useMemo(
    () => ({ ...VEHICLE_CLASS_RANK, ...(vehicleClassesMeta.data?.ranks ?? {}) }),
    [vehicleClassesMeta.data?.ranks],
  );

  const [vehicleRevalidatedNotice, setVehicleRevalidatedNotice] = useState<string | null>(null);

  useEffect(() => {
    const recCode = cargoOverLimit ? undefined : recommend.data?.recommendedVehicleClass;
    const current = form.getValues('minVehicleClass');
    const weight = localClassWeightKg ?? localChargeable ?? cargoForRecommend.deadWeightKg;
    const recRank = recCode ? (vehicleRankMap[recCode] ?? 1) : 1;

    const isSpecSuitable = (code: string) => {
      const spec = vehicleSpecs.find((v) => v.code === code);
      if (!spec) return false;
      const weightOk = weight > 0 ? spec.maxChargeableWeightKg >= weight : true;
      const lengthOk = cargoForRecommend.lengthCm > 0 ? spec.maxLengthCm >= cargoForRecommend.lengthCm : true;
      const widthOk = cargoForRecommend.widthCm > 0 ? spec.maxWidthCm >= cargoForRecommend.widthCm : true;
      const heightOk = cargoForRecommend.heightCm > 0 ? spec.maxHeightCm >= cargoForRecommend.heightCm : true;
      const rankOk = recCode ? spec.rank >= recRank : true;
      return weightOk && lengthOk && widthOk && heightOk && rankOk;
    };

    if (cargoOverLimit) {
      if (current) {
        form.setValue('minVehicleClass', '', { shouldValidate: true });
        setVehicleRevalidatedNotice(
          t('jobs.vehicleClearedOverLimit', {
            defaultValue: 'Previous vehicle selection was cleared because cargo exceeds maximum limits.',
          }),
        );
      }
      return;
    }

    if (!recCode) return;

    if (!current) {
      form.setValue('minVehicleClass', recCode);
      setVehicleRevalidatedNotice(null);
      return;
    }

    if (!isSpecSuitable(current)) {
      form.setValue('minVehicleClass', recCode, { shouldValidate: true });
      setVehicleRevalidatedNotice(
        t('jobs.vehicleUpdatedForCargo', {
          defaultValue: 'Vehicle selection updated to {{class}} to match your latest cargo.',
          class: recCode.replace(/_/g, ' '),
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cargoForRecommend derives from watched cargo dimensions/weights
  }, [
    cargoOverLimit,
    recommend.data?.recommendedVehicleClass,
    localClassWeightKg,
    localChargeable,
    deadWeightKg,
    lengthCm,
    widthCm,
    heightCm,
    vehicleSpecs,
    vehicleRankMap,
    form,
    t,
  ]);

  // Clear trailer-only options when switching away from Semi / B-Double classes.
  useEffect(() => {
    const activeClass = minVehicleClass || recommend.data?.recommendedVehicleClass || '';
    if (!activeClass || isTrailerEquipmentClass(activeClass)) return;
    if (form.getValues('requiredTrailerBodyType')) {
      form.setValue('requiredTrailerBodyType', '');
    }
    if (form.getValues('requiresMezzanineFloor')) {
      form.setValue('requiresMezzanineFloor', false);
    }
  }, [minVehicleClass, recommend.data?.recommendedVehicleClass, form]);

  const [vehicleFilter, setVehicleFilter] = useState<'suitable' | 'all'>('suitable');
  const suitableVehicleCount = useMemo(() => {
    const recCode = recommend.data?.recommendedVehicleClass;
    const recRank = recCode ? (vehicleRankMap[recCode] ?? 1) : 1;
    const w = localClassWeightKg ?? localChargeable ?? cargoForRecommend.deadWeightKg;
    return vehicleSpecs.filter(
      (v) =>
        (w > 0 ? v.maxChargeableWeightKg >= w : true) &&
        (cargoForRecommend.lengthCm > 0 ? v.maxLengthCm >= cargoForRecommend.lengthCm : true) &&
        (cargoForRecommend.widthCm > 0 ? v.maxWidthCm >= cargoForRecommend.widthCm : true) &&
        (cargoForRecommend.heightCm > 0 ? v.maxHeightCm >= cargoForRecommend.heightCm : true) &&
        (recCode ? v.rank >= recRank : true),
    ).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cargoForRecommend is derived from the watched fields below
  }, [
    recommend.data?.recommendedVehicleClass,
    localClassWeightKg,
    localChargeable,
    deadWeightKg,
    lengthCm,
    widthCm,
    heightCm,
    vehicleSpecs,
    vehicleRankMap,
  ]);

  const transitMinutes = useMemo(() => {
    if (routeEstimate?.durationMinutes && routeEstimate.durationMinutes > 0) {
      return Math.round(routeEstimate.durationMinutes);
    }
    const km = Number(distanceKm) || 25;
    return Math.max(12, Math.round(km * 1.5));
  }, [routeEstimate?.durationMinutes, distanceKm]);

  const vehicleTitle = useMemo(() => {
    const selectedCode = minVehicleClass || recommend.data?.recommendedVehicleClass;
    if (selectedCode) {
      const spec = vehicleSpecs.find((v) => v.code === selectedCode);
      return spec?.name || selectedCode.replace(/_/g, ' ');
    }
    if (pricingModel === 'HOURLY') return 'Commercial Hourly Freight';
    return 'Commercial Freight Vehicle';
  }, [minVehicleClass, recommend.data?.recommendedVehicleClass, vehicleSpecs, pricingModel]);

  const save = useMutation({
    mutationFn: async (values: JobCreateForm) => {
      const payload = buildJobPayload(values, stopCoordsRef.current);
      if (isEdit) return { job: await updateJob(jobId, payload), publish: null };
      const job = await createJob(payload);
      if (!isClaimingGuestDraft) {
        if (senderDraftScope) clearSenderJobDraft(senderDraftScope);
        return { job, publish: null };
      }
      // Guest draft is now server-owned — never create it twice.
      clearGuestJobDraft();
      try {
        return { job, publish: await requestPublishJob(job.id) };
      } catch {
        return { job, publish: null };
      }
    },
    onSuccess: ({ job, publish }) => {
      if (isClaimingGuestDraft) {
        if (publish?.status === 'BLOCKED' && publish.href) {
          toast.info(
            t('jobs.guestClaimBlockedToast', {
              defaultValue:
                'Job saved. Finish verification so CLOX can approve you — carriers will not see it until then.',
            }),
          );
          navigate(publish.href, { replace: true });
          return;
        }
        toast.success(
          publish
            ? t('jobs.publishLiveToast', {
                defaultValue: 'Job published — open for carrier bids.',
              })
            : t('jobs.guestClaimSavedToast', {
                defaultValue: 'Job saved as a draft. Open it to publish.',
              }),
        );
        navigate(`/jobs/${job.id}`, { replace: true });
        return;
      }
      toast.success(isEdit ? t('jobs.draftUpdated') : t('saved'));
      navigate(`/jobs/${job.id}`, { replace: true });
    },
  });

  /** Guest Publish: keep the draft in this browser, then register → OTP → claim. */
  const submitGuest = (values: JobCreateForm) => {
    saveGuestJobDraft({ values: values as unknown as Record<string, unknown> });
    const qs = new URLSearchParams();
    const email = loadGuestJobDraft()?.email;
    if (email) qs.set('email', email);
    const invite = searchParams.get('invite')?.trim();
    if (invite) qs.set('invite', invite);
    qs.set('next', `/jobs/new?${GUEST_CLAIM_QUERY}=1`);
    navigate(`/register/sender?${qs.toString()}`);
  };

  const claimHydratedRef = useRef(false);
  const localDraftHydratedRef = useRef(false);
  const [restoredLocalDraft, setRestoredLocalDraft] = useState(false);
  const shouldPersistLocalDraft = !isEdit && !cloneFromId && !isClaimingGuestDraft;

  useEffect(() => {
    if (!isClaimingGuestDraft || role !== AppRole.SENDER || claimHydratedRef.current) return;
    claimHydratedRef.current = true;
    const draft = loadGuestJobDraft();
    if (!draft?.values) return;
    const restored = { ...(draft.values as Partial<JobCreateForm>) };
    const restoredState = restored.pickupState || senderDefaultState;
    if (restored.pickupAt && !isDatetimeLocalNotInPast(restored.pickupAt, restoredState)) {
      restored.pickupAt = defaultPickupDatetimeLocal(restoredState);
    }
    const merged = { ...form.getValues(), ...restored } as JobCreateForm;
    pricingManuallySelectedRef.current = true;
    form.reset(merged);

    const needsDgDoc =
      (merged.loadDg || merged.loadTypes?.includes('DG')) && !merged.dgDocumentId;
    if (needsDgDoc) {
      setStep('load');
      return;
    }

    // Already validated and clicked "Register & publish" before OTP — submit automatically
    // when valid so the sender doesn't have to click Publish a second time.
    const parsed = schema.safeParse(merged);
    if (parsed.success) {
      save.mutate(merged);
      return;
    }
    setStep('confirm');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-time restore & auto-claim after login
  }, [isClaimingGuestDraft, role]);

  // Restore browser-saved draft on refresh (both guest /post-job and signed-in /jobs/new).
  useEffect(() => {
    if (!shouldPersistLocalDraft || localDraftHydratedRef.current) return;
    if (!guest && !senderDraftScope) return;
    localDraftHydratedRef.current = true;
    const draft = guest ? loadGuestJobDraft() : loadSenderJobDraft(senderDraftScope);
    if (!draft?.values) return;
    const restored = { ...(draft.values as Partial<JobCreateForm>) };
    const restoredState = restored.pickupState || senderDefaultState;
    if (restored.pickupAt && !isDatetimeLocalNotInPast(restored.pickupAt, restoredState)) {
      restored.pickupAt = defaultPickupDatetimeLocal(restoredState);
    }
    pricingManuallySelectedRef.current = true;
    form.reset({ ...form.getValues(), ...restored });
    if (draft.step && (DRAFT_WIZARD_STEPS as readonly string[]).includes(draft.step)) {
      setStep(draft.step as DraftWizardStep);
    }
    setRestoredLocalDraft(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-time restore on mount
  }, [shouldPersistLocalDraft, guest, senderDraftScope]);

  // Debounced auto-save to localStorage so refreshing never wipes in-progress work.
  useEffect(() => {
    if (!shouldPersistLocalDraft) return;
    if (!guest && !senderDraftScope) return;
    let timer: number | undefined;
    const subscription = form.watch((values) => {
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const snapshot = values as Record<string, unknown>;
        if (guest) {
          saveGuestJobDraft({ values: snapshot, step });
        } else {
          saveSenderJobDraft(senderDraftScope, { values: snapshot, step });
        }
      }, 400);
    });
    return () => {
      if (timer != null) window.clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [shouldPersistLocalDraft, guest, senderDraftScope, form, step]);

  // Also persist current wizard step immediately when navigating between steps.
  useEffect(() => {
    if (!shouldPersistLocalDraft || !localDraftHydratedRef.current) return;
    if (!guest && !senderDraftScope) return;
    if (!form.formState.isDirty && !restoredLocalDraft) return;
    const snapshot = form.getValues() as unknown as Record<string, unknown>;
    if (guest) {
      saveGuestJobDraft({ values: snapshot, step });
    } else {
      saveSenderJobDraft(senderDraftScope, { values: snapshot, step });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist step transitions
  }, [step]);

  const handleClearSavedDraft = () => {
    if (guest) {
      const email = loadGuestJobDraft()?.email ?? null;
      clearGuestJobDraft();
      if (email) saveGuestJobDraft({ email, values: null, step: 'load' });
    } else if (senderDraftScope) {
      clearSenderJobDraft(senderDraftScope);
    }
    const defaults = getStateStopDefaults(senderDefaultState);
    pricingManuallySelectedRef.current = false;
    form.reset({
      pricingModel: 'PER_KM',
      distanceKm: undefined,
      pickupAt: defaultPickupDatetimeLocal(senderDefaultState),
      dropoffWindowStart: '',
      dropoffWindowEnd: '',
      pickupAddressLine: defaults.pickupAddressLine,
      pickupSuburb: defaults.pickupSuburb,
      pickupState: senderDefaultState,
      pickupPostcode: defaults.pickupPostcode,
      pickupWeightKg: DEFAULT_STOP_WEIGHT_KG,
      extraPickups: [],
      dropoffAddressLine: defaults.dropoffAddressLine,
      dropoffSuburb: defaults.dropoffSuburb,
      dropoffState: senderDefaultState,
      dropoffPostcode: defaults.dropoffPostcode,
      dropoffWeightKg: DEFAULT_STOP_WEIGHT_KG,
      extraDropoffs: [],
      deadWeightKg: DEFAULT_STOP_WEIGHT_KG,
      lengthCm: 120,
      widthCm: 80,
      heightCm: 80,
      loadDg: false,
      loadTypes: ['GENERAL'],
      loadTypeSubtypes: ensureDefaultSubtypesForParents(['GENERAL'], []),
      minVehicleClass: undefined,
      dgDocumentId: null,
      receiverName: '',
      receiverEmail: '',
      receiverPhone: '',
      receiverAltEmail: '',
      receiverAltPhone: '',
      siteManeuverability: 'STANDARD_INDUSTRIAL',
      siteFacility: 'GROUND_LEVEL',
      siteInductionUrl: '',
      siteInductionNotes: '',
      siteInductionMode: 'REQUIRED_AFTER_AWARD',
      siteInductionDeadlineHours: 24,
      siteDisclaimerAccepted: false,
    });
    setStep('load');
    setRestoredLocalDraft(false);
  };

  const stepIndex = DRAFT_WIZARD_STEPS.indexOf(step);

  /** Keep hidden dropoff/dead weights synced to valid pickupWeightKg without overwriting cleared user cargo inputs. */
  const repairNaNCargoNumbers = () => {
    const pickup = Number(form.getValues('pickupWeightKg'));
    if (!Number.isFinite(pickup) || pickup <= 0) return;
    for (const key of ['dropoffWeightKg', 'deadWeightKg'] as const) {
      const current = Number(form.getValues(key));
      if (!Number.isFinite(current) || current <= 0) {
        form.setValue(key, pickup, { shouldValidate: false, shouldDirty: false });
      }
    }
  };

  /**
   * Run step-specific cross-field checks that live in Zod `.superRefine()`.
   * Zod skips object-level `.superRefine()` while later-step fields (e.g. receiver
   * details or siteDisclaimerAccepted on `confirm`) are still invalid, so we enforce
   * each step's cross-field rules here before advancing.
   */
  const validateStepCrossFields = (stepId: DraftWizardStep): boolean => {
    const values = form.getValues();
    let ok = true;

    if (stepId === 'load') {
      const nonDgParents = (values.loadTypes ?? []).filter((c) => c !== 'DG');
      if (nonDgParents.length > 1) {
        form.setError('loadTypes', {
          type: 'manual',
          message: t('validation.loadTypesOneParent', {
            defaultValue: 'Select at most one freight category (plus optional Dangerous Goods)',
          }),
        });
        ok = false;
      }
      const missingSubtypeParents = parentsMissingRequiredSubtype(
        values.loadTypes ?? [],
        values.loadTypeSubtypes ?? [],
      );
      if (missingSubtypeParents.length > 0) {
        form.setError('loadTypeSubtypes', {
          type: 'manual',
          message: t('validation.loadTypeSubtypeRequired', {
            defaultValue: 'Select at least one sub-type for each selected load type.',
          }),
        });
        ok = false;
      }
      if (!guest && (values.loadDg || values.loadTypes?.includes('DG')) && !values.dgDocumentId) {
        form.setError('dgDocumentId', {
          type: 'manual',
          message: t('validation.dgDocumentRequired', {
            defaultValue: 'Please upload the Dangerous Goods (DG) document for this load',
          }),
        });
        ok = false;
      }

      const deadForChargeable = positiveWeightKg(
        values.pickupWeightKg,
        values.deadWeightKg,
        DEFAULT_STOP_WEIGHT_KG,
      );
      const chargeable = chargeableWeightKg({
        deadWeightKg: deadForChargeable,
        lengthCm: values.lengthCm,
        widthCm: values.widthCm,
        heightCm: values.heightCm,
      });
      if (isChargeableOverLimit(chargeable)) {
        form.setError('pickupWeightKg', {
          type: 'manual',
          message: t('validation.chargeableOverLimit', {
            kg: chargeable.toFixed(1),
            max: MAX_JOB_CHARGEABLE_WEIGHT_KG,
          }),
        });
        ok = false;
      }
    }

    if (stepId === 'route') {
      if (
        values.pricingModel === 'PER_KM' &&
        (values.distanceKm == null || !Number.isFinite(values.distanceKm) || values.distanceKm <= 0)
      ) {
        form.setError('distanceKm', {
          type: 'manual',
          message: t('validation.distancePositive'),
        });
        ok = false;
      }
      if (!isValidAuPostcodeForState(values.pickupPostcode, values.pickupState)) {
        form.setError('pickupPostcode', {
          type: 'manual',
          message: auPostcodeErrorForState(values.pickupState),
        });
        ok = false;
      }
      if (!isValidAuPostcodeForState(values.dropoffPostcode, values.dropoffState)) {
        form.setError('dropoffPostcode', {
          type: 'manual',
          message: auPostcodeErrorForState(values.dropoffState),
        });
        ok = false;
      }
      if (
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(values.pickupAt) &&
        !isDatetimeLocalNotInPast(values.pickupAt, values.pickupState)
      ) {
        form.setError('pickupAt', {
          type: 'manual',
          message: t('validation.pickupAtPast', {
            defaultValue: 'Pickup must be the current time or later.',
          }),
        });
        ok = false;
      }

      if (values.pricingModel === 'HOURLY') {
        (values.extraPickups ?? []).forEach((p, idx) => {
          if (!p.addressLine || p.addressLine.length < 2) {
            form.setError(`extraPickups.${idx}.addressLine`, {
              type: 'manual',
              message: t('validation.pickupAddressRequired', {
                defaultValue: `Enter pickup #${idx + 2} street address`,
              }),
            });
            ok = false;
          }
          if (!p.suburb || p.suburb.length < 2) {
            form.setError(`extraPickups.${idx}.suburb`, {
              type: 'manual',
              message: t('validation.pickupSuburbRequired', {
                defaultValue: `Enter pickup #${idx + 2} suburb`,
              }),
            });
            ok = false;
          }
          const pState = p.state?.trim() || values.pickupState?.trim() || senderDefaultState;
          if (!isValidAuPostcodeForState(p.postcode, pState)) {
            form.setError(`extraPickups.${idx}.postcode`, {
              type: 'manual',
              message: auPostcodeErrorForState(pState),
            });
            ok = false;
          }
        });

        (values.extraDropoffs ?? []).forEach((d, idx) => {
          if (!d.addressLine || d.addressLine.length < 2) {
            form.setError(`extraDropoffs.${idx}.addressLine`, {
              type: 'manual',
              message: t('validation.dropoffAddressRequired', {
                defaultValue: `Enter dropoff #${idx + 2} street address`,
              }),
            });
            ok = false;
          }
          if (!d.suburb || d.suburb.length < 2) {
            form.setError(`extraDropoffs.${idx}.suburb`, {
              type: 'manual',
              message: t('validation.dropoffSuburbRequired', {
                defaultValue: `Enter dropoff #${idx + 2} suburb`,
              }),
            });
            ok = false;
          }
          const dState = d.state?.trim() || values.dropoffState?.trim() || senderDefaultState;
          if (!isValidAuPostcodeForState(d.postcode, dState)) {
            form.setError(`extraDropoffs.${idx}.postcode`, {
              type: 'manual',
              message: auPostcodeErrorForState(dState),
            });
            ok = false;
          }
        });
      }
    }

    return ok;
  };

  const confirm = useConfirm();
  const formRef = useRef<HTMLFormElement | null>(null);
  const errorSummaryRef = useRef<HTMLDivElement | null>(null);
  const [showStepErrorSummary, setShowStepErrorSummary] = useState(false);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<string | null>(null);

  const focusFieldByName = (fieldName: string) => {
    const root = formRef.current;
    if (!root) return;
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(fieldName)
        : fieldName.replace(/(["\\[\].])/g, '\\$1');
    const target =
      (root.querySelector(`[name="${escaped}"]`) as HTMLElement | null) ??
      (root.querySelector(`#${escaped}`) as HTMLElement | null) ??
      (root.querySelector('[aria-invalid="true"]') as HTMLElement | null);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => {
        target.focus?.({ preventScroll: true });
      }, 120);
    } else if (errorSummaryRef.current) {
      errorSummaryRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      errorSummaryRef.current.focus({ preventScroll: true });
    }
  };

  const focusFirstStepError = (stepId: DraftWizardStep) => {
    setShowStepErrorSummary(true);
    window.setTimeout(() => {
      const items = collectStepValidationErrors(
        form.formState.errors as Record<string, unknown>,
        DRAFT_STEP_FIELDS[stepId],
      );
      if (items[0]) {
        focusFieldByName(items[0].field);
      } else if (errorSummaryRef.current) {
        errorSummaryRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        errorSummaryRef.current.focus({ preventScroll: true });
      }
    }, 60);
  };

  const activeStepErrors = useMemo(
    () =>
      showStepErrorSummary
        ? collectStepValidationErrors(
            form.formState.errors as Record<string, unknown>,
            DRAFT_STEP_FIELDS[step],
          )
        : [],
    [showStepErrorSummary, form.formState.errors, step],
  );

  useEffect(() => {
    if (showStepErrorSummary && activeStepErrors.length === 0) {
      setShowStepErrorSummary(false);
    }
  }, [showStepErrorSummary, activeStepErrors.length]);

  const handleSaveLocalDraft = () => {
    const snapshot = form.getValues() as unknown as Record<string, unknown>;
    if (guest) {
      saveGuestJobDraft({ values: snapshot, step });
    } else if (senderDraftScope) {
      saveSenderJobDraft(senderDraftScope, { values: snapshot, step });
    } else if (isEdit) {
      repairNaNCargoNumbers();
      void form.handleSubmit(
        (values) => save.mutate(values as JobCreateForm),
        (errors) => {
          const errorKeys = Object.keys(errors) as (keyof JobCreateForm)[];
          const stepWithError = DRAFT_WIZARD_STEPS.find((stepId) =>
            DRAFT_STEP_FIELDS[stepId].some((field) => errorKeys.includes(field)),
          );
          const targetStep = stepWithError ?? step;
          setStep(targetStep);
          focusFirstStepError(targetStep);
        },
      )();
      return;
    }
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    setLastDraftSavedAt(`${hh}:${mm}`);
    toast.success(
      t('jobs.draftSavedLocalToast', {
        defaultValue: 'Draft saved — your progress is kept safe in this browser.',
      }),
    );
  };

  const handleCancel = async () => {
    if (form.formState.isDirty) {
      const ok = await confirm({
        title: t('jobs.cancelConfirmTitle', { defaultValue: 'Leave job form?' }),
        description: t('jobs.cancelConfirmBody', {
          defaultValue:
            'You have unsaved edits. Save a draft first or confirm to leave this page.',
        }),
        confirmLabel: t('jobs.cancelConfirmLeave', { defaultValue: 'Leave without saving' }),
        tone: 'destructive',
      });
      if (!ok) return;
    }
    navigate(cancelTo);
  };

  const goToStep = async (next: DraftWizardStep) => {
    const targetIdx = DRAFT_WIZARD_STEPS.indexOf(next);
    if (targetIdx < 0 || targetIdx === stepIndex) return;
    if (targetIdx > stepIndex) {
      for (let i = stepIndex; i < targetIdx; i++) {
        const stepId = DRAFT_WIZARD_STEPS[i]!;
        if (stepId === 'load') repairNaNCargoNumbers();
        const ok = await form.trigger(DRAFT_STEP_FIELDS[stepId]);
        const crossOk = validateStepCrossFields(stepId);
        if (!ok || !crossOk) {
          setStep(stepId);
          focusFirstStepError(stepId);
          return;
        }
      }
    }
    setShowStepErrorSummary(false);
    setStep(next);
  };

  const goBack = () => {
    if (stepIndex <= 0) return;
    void goToStep(DRAFT_WIZARD_STEPS[stepIndex - 1]!);
  };

  const goNext = async () => {
    if (step === 'confirm' || isAdvancing) return;
    setIsAdvancing(true);
    try {
      // Per-km: wait for in-flight route suggest so Distance is filled before validation.
      if (step === 'route' && pricingModel === 'PER_KM') {
        const current = form.getValues('distanceKm');
        const needsSuggest = current == null || !Number.isFinite(current) || current <= 0;
        if (needsSuggest && routeSuggestPromise.current) {
          const route = await routeSuggestPromise.current;
          if (route?.distanceKm != null && route.distanceKm > 0) {
            form.setValue('distanceKm', route.distanceKm, { shouldValidate: true });
          }
        }
      }
      if (step === 'load') repairNaNCargoNumbers();
      await goToStep(DRAFT_WIZARD_STEPS[stepIndex + 1]!);
    } finally {
      setIsAdvancing(false);
    }
  };

  const wizardStepsMeta = [
    { id: 'load', label: t('jobs.wizard.stepLoad', { defaultValue: 'What are you moving?' }) },
    { id: 'route', label: t('jobs.wizard.stepRoute', { defaultValue: 'Route & timing' }) },
    { id: 'truck', label: t('jobs.wizard.stepTruck', { defaultValue: 'Truck & price' }) },
    { id: 'confirm', label: t('jobs.wizard.stepDelivery', { defaultValue: 'Delivery & review' }) },
  ] as const;
  const currentStepLabel =
    wizardStepsMeta.find((s) => s.id === step)?.label ?? '';

  const stepHint =
    step === 'route'
      ? t('jobs.wizard.routeHint', {
          defaultValue: 'Set how this job is priced and confirm route stops.',
        })
      : step === 'load'
        ? t('jobs.wizard.loadHint', {
            defaultValue: "Enter what you're shipping — weight, dimensions, and load type.",
          })
        : step === 'truck'
          ? t('jobs.wizard.truckHint', {
              defaultValue: 'Select the minimum vehicle class and review price guidance.',
            })
          : t('jobs.wizard.confirmHint');

  if (!guest && role !== AppRole.SENDER) return <Navigate to="/" replace />;
  if (isEdit && existing.isLoading) return <LoadingBlock label={t('jobs.loadingDetail')} />;
  if (isEdit && (existing.isError || !existing.data)) {
    return <Notice tone="error">{getErrorDetail(existing.error)}</Notice>;
  }

  return (
    <div className={step === 'truck' || step === 'load' ? 'max-w-5xl' : 'max-w-2xl'}>
      {guest ? null : (
        <Link to={cancelTo} className="text-sm text-clox-orange hover:underline">
          ← {isEdit ? t('jobs.backToJob') : t('jobs.backToJobs')}
        </Link>
      )}
      <div className={`mt-2 flex flex-wrap items-start justify-between gap-3`}>
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-clox-ink">
            {isEdit ? t('jobs.editTitle') : t('jobs.createTitle')}
          </h1>
          <p className="mt-1 text-sm text-clox-mute">
            {isEdit
              ? t('jobs.editHint')
              : t('jobs.createHint', {
              defaultValue: "Start with what you're shipping, then where it goes.",
                })}
          </p>
        </div>
        {isEdit && existing.data ? (
          <StatusPill tone={jobStatusTone(existing.data.status)}>
            {t(`jobStatuses.${existing.data.status}`, {
              defaultValue: existing.data.status,
            })}
          </StatusPill>
        ) : null}
      </div>

      {/* Explicit step progress indicator (Step X of N + progress bar) */}
      <div className="mt-4">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-clox-ink">
            {t('jobs.wizard.stepProgress', {
              current: stepIndex + 1,
              total: DRAFT_WIZARD_STEPS.length,
              label: currentStepLabel,
              defaultValue: `Step ${stepIndex + 1} of ${DRAFT_WIZARD_STEPS.length} · ${currentStepLabel}`,
            })}
          </span>
          {lastDraftSavedAt ? (
            <span className="text-[11px] text-clox-mute" role="status" aria-live="polite">
              {t('jobs.draftSavedAt', {
                time: lastDraftSavedAt,
                defaultValue: `Draft saved ${lastDraftSavedAt}`,
              })}
            </span>
          ) : null}
        </div>
        <div
          className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-clox-surface-alt"
          role="progressbar"
          aria-label={t('jobs.wizard.progressAria', { defaultValue: 'Job creation progress' })}
          aria-valuenow={stepIndex + 1}
          aria-valuemin={1}
          aria-valuemax={DRAFT_WIZARD_STEPS.length}
        >
          <div
            className="h-full rounded-full bg-clox-orange transition-all duration-300"
            style={{ width: `${((stepIndex + 1) / DRAFT_WIZARD_STEPS.length) * 100}%` }}
          />
        </div>
      </div>

      <StepChips
        className="mt-3"
        current={step}
        steps={wizardStepsMeta}
        onStepSelect={(id) => void goToStep(id as DraftWizardStep)}
        canSelectStep={() => true}
      />
      <p className="mt-2 text-xs text-clox-mute">{stepHint}</p>
      {isClaimingGuestDraft ? (
        <Notice tone="info" className="mt-3 text-xs">
          {t('jobs.guestClaimNotice', {
            defaultValue:
              'Welcome! We restored the job you started. Review it and press “Save & request publish” — CLOX will review your account before carriers can see it.',
          })}
        </Notice>
      ) : restoredLocalDraft ? (
        <Notice tone="info" className="mt-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t('jobs.draftRestoredNotice', {
                defaultValue: 'We restored your in-progress job from this browser.',
              })}
            </span>
            <button
              type="button"
              onClick={handleClearSavedDraft}
              className="font-semibold text-clox-orange hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange rounded-xs"
            >
              {t('jobs.clearSavedDraft', { defaultValue: 'Start fresh' })}
            </button>
          </div>
        </Notice>
      ) : null}

      <form
        ref={formRef}
        className="mt-6 pb-24 sm:pb-20"
        onSubmit={(e) => {
          e.preventDefault();
          if (step !== 'confirm') {
            void goNext();
            return;
          }
          repairNaNCargoNumbers();
          void form.handleSubmit(
            (values) => {
              setShowStepErrorSummary(false);
              if (guest) {
                submitGuest(values as JobCreateForm);
              } else {
                save.mutate(values as JobCreateForm);
              }
            },
            (errors) => {
              const errorKeys = Object.keys(errors) as (keyof JobCreateForm)[];
              const stepWithError = DRAFT_WIZARD_STEPS.find((stepId) =>
                DRAFT_STEP_FIELDS[stepId].some((field) => errorKeys.includes(field)),
              );
              const targetStep = stepWithError ?? step;
              setStep(targetStep);
              focusFirstStepError(targetStep);
            },
          )();
        }}
        noValidate
      >
        <ValidationErrorSummary
          ref={errorSummaryRef}
          errors={activeStepErrors}
          onFocusField={focusFieldByName}
        />
        {step === 'route' ? (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-clox-mute">
                {t('jobs.quickTimingLabel', { defaultValue: 'Quick pickup:' })}
              </span>
              {(
                [
                  { id: 'asap', label: t('jobs.timingPresetAsap', { defaultValue: 'ASAP (+1h)' }) },
                  { id: 'today', label: t('jobs.timingPresetToday', { defaultValue: 'Today (+2h)' }) },
                  { id: 'tomorrow', label: t('jobs.timingPresetTomorrow', { defaultValue: 'Tomorrow 8am' }) },
                  { id: 'next_business_day', label: t('jobs.timingPresetNextBusinessDay', { defaultValue: 'Next business day' }) },
                ] as Array<{ id: PickupTimingPreset; label: string }>
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    form.setValue('pickupAt', pickupPresetDatetimeLocal(preset.id, pickupState), {
                      shouldValidate: true,
                      shouldDirty: true,
                    });
                  }}
                  className="rounded-full border border-clox-border bg-clox-surface px-2.5 py-1 text-xs font-medium text-clox-ink transition hover:border-clox-orange hover:text-clox-orange"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <Field
              type="datetime-local"
              label={t('jobs.pickupAtLabel', { defaultValue: 'Pickup date & time' })}
              hint={t('jobs.pickupAtHint', {
                defaultValue:
                  'When the carrier should collect the freight (shown in the pickup state’s local time).',
              })}
              required
              error={form.formState.errors.pickupAt?.message}
              {...form.register('pickupAt')}
              min={minDatetimeLocalValue(pickupState)}
            />

            <div className="mb-4 rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
              <p className="text-xs font-semibold text-clox-ink">
                {t('jobs.receivingWindowTitle', {
                  defaultValue: 'Dropoff receiving hours (optional)',
                })}
              </p>
              <p className="mt-0.5 text-[11px] text-clox-mute">
                {t('jobs.receivingWindowHint', {
                  defaultValue:
                    'Warn carriers of warehouse or DC cut-off times (e.g. 07:00 – 14:30).',
                })}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field
                  type="time"
                  label={t('jobs.receivingWindowFrom', { defaultValue: 'Open from' })}
                  {...form.register('dropoffWindowStart')}
                />
                <Field
                  type="time"
                  label={t('jobs.receivingWindowTo', { defaultValue: 'Close / cut-off' })}
                  {...form.register('dropoffWindowEnd')}
                />
              </div>
            </div>

            <div className="mb-4 rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
              <p className="mb-3 font-display text-sm font-semibold text-clox-ink">
                {t('jobs.pickupLocationTitle', { defaultValue: 'Pickup Location' })}
              </p>
              {role === AppRole.SENDER ? (
                <SenderSavedAddressPicker
                  role="PICKUP"
                  addresses={savedAddresses}
                  currentAddress={{
                    addressLine: pickupAddressLine || '',
                    suburb: pickupSuburb || '',
                    state: pickupState || senderDefaultState,
                    postcode: pickupPostcode || '',
                    lat: stopCoords.pickup?.lat ?? null,
                    lng: stopCoords.pickup?.lng ?? null,
                  }}
                  onSelect={(addr) => {
                    form.setValue('pickupAddressLine', addr.addressLine, { shouldValidate: true, shouldDirty: true });
                    form.setValue('pickupSuburb', addr.suburb, { shouldValidate: true, shouldDirty: true });
                    form.setValue('pickupState', addr.state, { shouldValidate: true, shouldDirty: true });
                    form.setValue('pickupPostcode', addr.postcode, { shouldValidate: true, shouldDirty: true });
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
                state={pickupState || senderDefaultState}
                placeholder={t('jobs.pickupLocalitySearch', {
                  defaultValue: 'Quick-fill pickup suburb or postcode (e.g. Dandenong South or 3175)…',
                })}
                onSelect={(loc) => {
                  form.setValue('pickupSuburb', loc.suburb, { shouldValidate: true, shouldDirty: true });
                  form.setValue('pickupState', loc.state, { shouldValidate: true, shouldDirty: true });
                  form.setValue('pickupPostcode', loc.postcode, { shouldValidate: true, shouldDirty: true });
                  setPinnedStopCoord(
                    'pickup',
                    { lat: loc.lat, lng: loc.lng },
                    makeStopAddressKey(loc.state, loc.postcode, loc.suburb),
                  );
                }}
              />
              <Field
                label={t('jobs.addressLineLabel', { defaultValue: 'Street Address' })}
                required
                placeholder={getStateStopDefaults(pickupState || senderDefaultState).pickupAddressLine}
                error={form.formState.errors.pickupAddressLine?.message}
                {...form.register('pickupAddressLine')}
              />
              <div className="grid grid-cols-1 gap-0 sm:grid-cols-3 sm:gap-2">
                <Field
                  label={t('jobs.suburbLabel', { defaultValue: 'Suburb' })}
                  required
                  placeholder={getStateStopDefaults(pickupState || senderDefaultState).pickupSuburb}
                  error={form.formState.errors.pickupSuburb?.message}
                  {...form.register('pickupSuburb')}
                />
                <Select
                  label={t('jobs.stateLabel', { defaultValue: 'State' })}
                  required
                  error={form.formState.errors.pickupState?.message}
                  value={pickupState}
                  {...form.register('pickupState')}
                >
                  {AU_STATE_OPTIONS.map((st) => {
                    const isDisabled =
                      enabledStateCodes != null &&
                      !enabledStateCodes.has(st.code) &&
                      pickupState !== st.code;
                    return (
                      <option key={st.code} value={st.code} disabled={isDisabled}>
                        {st.label}
                        {isDisabled ? ' (Not active)' : ''}
                      </option>
                    );
                  })}
                </Select>
                <Field
                  label={t('jobs.postcodeLabel', { defaultValue: 'Postcode' })}
                  required
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={getStateStopDefaults(pickupState || senderDefaultState).pickupPostcode}
                  error={form.formState.errors.pickupPostcode?.message}
                  {...form.register('pickupPostcode')}
                />
              </div>
            </div>

            <div className="mb-4 space-y-3">
              {extraPickupsArray.fields.map((field, index) => {
                const extraState = extraPickups?.[index]?.state || pickupState || senderDefaultState;
                const extraDefaults = getStateStopDefaults(extraState);
                return (
                  <div
                    key={field.id}
                    className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="font-display text-sm font-semibold text-clox-ink">
                        {t('jobs.additionalPickupTitle', {
                          defaultValue: `Pickup Location #${index + 2}`,
                          num: index + 2,
                        })}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-xs text-[var(--status-danger)]"
                        onClick={() => extraPickupsArray.remove(index)}
                      >
                        {t('jobs.removeStop', { defaultValue: 'Remove Pickup' })}
                      </Button>
                    </div>
                    <AuLocalityPicker
                      state={extraState}
                      placeholder={t('jobs.extraPickupLocalitySearch', {
                        defaultValue: 'Quick-fill pickup suburb or postcode…',
                      })}
                      onSelect={(loc) => {
                        form.setValue(`extraPickups.${index}.suburb`, loc.suburb, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        form.setValue(`extraPickups.${index}.state`, loc.state, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        form.setValue(`extraPickups.${index}.postcode`, loc.postcode, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        setPinnedStopCoord(
                          `extra-pickup-${index}`,
                          { lat: loc.lat, lng: loc.lng },
                          makeStopAddressKey(loc.state, loc.postcode, loc.suburb),
                        );
                      }}
                    />
                    <Field
                      label={t('jobs.addressLineLabel', { defaultValue: 'Street Address' })}
                      required
                      placeholder={extraDefaults.pickupAddressLine}
                      error={form.formState.errors.extraPickups?.[index]?.addressLine?.message}
                      {...form.register(`extraPickups.${index}.addressLine` as const)}
                    />
                    <div className="grid grid-cols-1 gap-0 sm:grid-cols-3 sm:gap-2">
                      <Field
                        label={t('jobs.suburbLabel', { defaultValue: 'Suburb' })}
                        required
                        placeholder={extraDefaults.pickupSuburb}
                        error={form.formState.errors.extraPickups?.[index]?.suburb?.message}
                        {...form.register(`extraPickups.${index}.suburb` as const)}
                      />
                      <Select
                        label={t('jobs.stateLabel', { defaultValue: 'State' })}
                        value={extraState}
                        error={form.formState.errors.extraPickups?.[index]?.state?.message}
                        {...form.register(`extraPickups.${index}.state` as const)}
                      >
                        {AU_STATE_OPTIONS.map((st) => {
                          const isDisabled =
                            enabledStateCodes != null &&
                            !enabledStateCodes.has(st.code) &&
                            extraState !== st.code;
                          return (
                            <option key={st.code} value={st.code} disabled={isDisabled}>
                              {st.label}
                              {isDisabled ? ' (Not active)' : ''}
                            </option>
                          );
                        })}
                      </Select>
                      <Field
                        label={t('jobs.postcodeLabel', { defaultValue: 'Postcode' })}
                        required
                        inputMode="numeric"
                        maxLength={4}
                        placeholder={extraDefaults.pickupPostcode}
                        error={form.formState.errors.extraPickups?.[index]?.postcode?.message}
                        {...form.register(`extraPickups.${index}.postcode` as const)}
                      />
                    </div>
                  </div>
                );
              })}
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    extraPickupsArray.append({
                      addressLine: '',
                      suburb: '',
                      state: pickupState || senderDefaultState,
                      postcode: '',
                    });
                    if (pricingModel !== 'HOURLY') {
                      form.setValue('pricingModel', 'HOURLY', { shouldValidate: true, shouldDirty: true });
                    }
                  }}
                >
                  +{' '}
                  {t('jobs.addPickupStopButton', {
                    defaultValue: 'Add Another Pickup Stop',
                  })}
                </Button>
              </div>
            </div>

            <div className="mb-4 rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
              <p className="mb-3 font-display text-sm font-semibold text-clox-ink">
                {t('jobs.dropoffLocationTitle', { defaultValue: 'Dropoff Location' })}
              </p>
              {role === AppRole.SENDER ? (
                <SenderSavedAddressPicker
                  role="DROPOFF"
                  addresses={savedAddresses}
                  currentAddress={{
                    addressLine: dropoffAddressLine || '',
                    suburb: dropoffSuburb || '',
                    state: dropoffState || senderDefaultState,
                    postcode: dropoffPostcode || '',
                    lat: stopCoords.dropoff?.lat ?? null,
                    lng: stopCoords.dropoff?.lng ?? null,
                    contactName: receiverName || undefined,
                    contactPhone: receiverPhone || undefined,
                    contactEmail: receiverEmail || undefined,
                  }}
                  onSelect={(addr) => {
                    form.setValue('dropoffAddressLine', addr.addressLine, { shouldValidate: true, shouldDirty: true });
                    form.setValue('dropoffSuburb', addr.suburb, { shouldValidate: true, shouldDirty: true });
                    form.setValue('dropoffState', addr.state, { shouldValidate: true, shouldDirty: true });
                    form.setValue('dropoffPostcode', addr.postcode, { shouldValidate: true, shouldDirty: true });
                    if (typeof addr.lat === 'number' && typeof addr.lng === 'number') {
                      setPinnedStopCoord(
                        'dropoff',
                        { lat: addr.lat, lng: addr.lng },
                        makeStopAddressKey(addr.state, addr.postcode, addr.suburb),
                      );
                    }
                    if (addr.defaultContactName && !form.getValues('receiverName')) {
                      form.setValue('receiverName', addr.defaultContactName, { shouldValidate: true });
                    }
                    if (addr.defaultContactEmail && !form.getValues('receiverEmail')) {
                      form.setValue('receiverEmail', addr.defaultContactEmail, { shouldValidate: true });
                    }
                    if (addr.defaultContactPhone && !form.getValues('receiverPhone')) {
                      form.setValue('receiverPhone', addr.defaultContactPhone, { shouldValidate: true });
                    }
                  }}
                />
              ) : null}
              <AuLocalityPicker
                state={dropoffState || senderDefaultState}
                placeholder={t('jobs.dropoffLocalitySearch', {
                  defaultValue: 'Quick-fill dropoff suburb or postcode (e.g. Mildura or 3500)…',
                })}
                onSelect={(loc) => {
                  form.setValue('dropoffSuburb', loc.suburb, { shouldValidate: true, shouldDirty: true });
                  form.setValue('dropoffState', loc.state, { shouldValidate: true, shouldDirty: true });
                  form.setValue('dropoffPostcode', loc.postcode, { shouldValidate: true, shouldDirty: true });
                  setPinnedStopCoord(
                    'dropoff',
                    { lat: loc.lat, lng: loc.lng },
                    makeStopAddressKey(loc.state, loc.postcode, loc.suburb),
                  );
                }}
              />
              <Field
                label={t('jobs.addressLineLabel', { defaultValue: 'Street Address' })}
                required
                placeholder={getStateStopDefaults(dropoffState || senderDefaultState).dropoffAddressLine}
                error={form.formState.errors.dropoffAddressLine?.message}
                {...form.register('dropoffAddressLine')}
              />
              <div className="grid grid-cols-1 gap-0 sm:grid-cols-3 sm:gap-2">
                <Field
                  label={t('jobs.suburbLabel', { defaultValue: 'Suburb' })}
                  required
                  placeholder={getStateStopDefaults(dropoffState || senderDefaultState).dropoffSuburb}
                  error={form.formState.errors.dropoffSuburb?.message}
                  {...form.register('dropoffSuburb')}
                />
                <Select
                  label={t('jobs.stateLabel', { defaultValue: 'State' })}
                  required
                  error={form.formState.errors.dropoffState?.message}
                  value={dropoffState}
                  {...form.register('dropoffState')}
                >
                  {AU_STATE_OPTIONS.map((st) => {
                    const isDisabled =
                      enabledStateCodes != null &&
                      !enabledStateCodes.has(st.code) &&
                      dropoffState !== st.code;
                    return (
                      <option key={st.code} value={st.code} disabled={isDisabled}>
                        {st.label}
                        {isDisabled ? ' (Not active)' : ''}
                      </option>
                    );
                  })}
                </Select>
                <Field
                  label={t('jobs.postcodeLabel', { defaultValue: 'Postcode' })}
                  required
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={getStateStopDefaults(dropoffState || senderDefaultState).dropoffPostcode}
                  error={form.formState.errors.dropoffPostcode?.message}
                  {...form.register('dropoffPostcode')}
                />
              </div>
            </div>

            <div className="mb-4 space-y-3">
              {extraDropoffsArray.fields.map((field, index) => {
                const extraDropState = extraDropoffs?.[index]?.state || dropoffState || senderDefaultState;
                const extraDropDefaults = getStateStopDefaults(extraDropState);
                return (
                  <div
                    key={field.id}
                    className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="font-display text-sm font-semibold text-clox-ink">
                        {t('jobs.additionalDropoffTitle', {
                          defaultValue: `Dropoff Location #${index + 2}`,
                          num: index + 2,
                        })}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-xs text-[var(--status-danger)]"
                        onClick={() => extraDropoffsArray.remove(index)}
                      >
                        {t('jobs.removeDropoffStop', { defaultValue: 'Remove Dropoff' })}
                      </Button>
                    </div>
                    <AuLocalityPicker
                      state={extraDropState}
                      placeholder={t('jobs.extraDropoffLocalitySearch', {
                        defaultValue: 'Quick-fill dropoff suburb or postcode…',
                      })}
                      onSelect={(loc) => {
                        form.setValue(`extraDropoffs.${index}.suburb`, loc.suburb, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        form.setValue(`extraDropoffs.${index}.state`, loc.state, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        form.setValue(`extraDropoffs.${index}.postcode`, loc.postcode, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        setPinnedStopCoord(
                          `extra-dropoff-${index}`,
                          { lat: loc.lat, lng: loc.lng },
                          makeStopAddressKey(loc.state, loc.postcode, loc.suburb),
                        );
                      }}
                    />
                    <Field
                      label={t('jobs.addressLineLabel', { defaultValue: 'Street Address' })}
                      required
                      placeholder={extraDropDefaults.dropoffAddressLine}
                      error={form.formState.errors.extraDropoffs?.[index]?.addressLine?.message}
                      {...form.register(`extraDropoffs.${index}.addressLine` as const)}
                    />
                    <div className="grid grid-cols-1 gap-0 sm:grid-cols-3 sm:gap-2">
                      <Field
                        label={t('jobs.suburbLabel', { defaultValue: 'Suburb' })}
                        required
                        placeholder={extraDropDefaults.dropoffSuburb}
                        error={form.formState.errors.extraDropoffs?.[index]?.suburb?.message}
                        {...form.register(`extraDropoffs.${index}.suburb` as const)}
                      />
                      <Select
                        label={t('jobs.stateLabel', { defaultValue: 'State' })}
                        value={extraDropState}
                        error={form.formState.errors.extraDropoffs?.[index]?.state?.message}
                        {...form.register(`extraDropoffs.${index}.state` as const)}
                      >
                        {AU_STATE_OPTIONS.map((st) => {
                          const isDisabled =
                            enabledStateCodes != null &&
                            !enabledStateCodes.has(st.code) &&
                            extraDropState !== st.code;
                          return (
                            <option key={st.code} value={st.code} disabled={isDisabled}>
                              {st.label}
                              {isDisabled ? ' (Not active)' : ''}
                            </option>
                          );
                        })}
                      </Select>
                      <Field
                        label={t('jobs.postcodeLabel', { defaultValue: 'Postcode' })}
                        required
                        inputMode="numeric"
                        maxLength={4}
                        placeholder={extraDropDefaults.dropoffPostcode}
                        error={form.formState.errors.extraDropoffs?.[index]?.postcode?.message}
                        {...form.register(`extraDropoffs.${index}.postcode` as const)}
                      />
                    </div>
                  </div>
                );
              })}
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    extraDropoffsArray.append({
                      addressLine: '',
                      suburb: '',
                      state: dropoffState || senderDefaultState,
                      postcode: '',
                      receiverName: '',
                      receiverEmail: '',
                    });
                    if (pricingModel !== 'HOURLY') {
                      form.setValue('pricingModel', 'HOURLY', { shouldValidate: true, shouldDirty: true });
                    }
                  }}
                >
                  +{' '}
                  {t('jobs.addDropoffStopButton', {
                    defaultValue: 'Add Another Dropoff Stop',
                  })}
                </Button>
              </div>
            </div>

            {routeSuggestStatus === 'loading' &&
            !routeEstimate?.encodedPolyline &&
            routePreviewStops.length < 2 ? (
              <div
                className="mb-4 flex items-center gap-2 rounded-clox-md border border-clox-border bg-clox-surface px-3.5 py-2.5 text-xs text-clox-mute"
                role="status"
                aria-live="polite"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-clox-orange" aria-hidden />
                <span>
                  {t('jobs.routePreviewLoading', {
                    defaultValue: 'Calculating road route and transit time…',
                  })}
                </span>
              </div>
            ) : routeEstimate?.encodedPolyline || routePreviewStops.length >= 2 ? (
              <div className="mb-4 rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-clox-surface-alt text-clox-orange">
                      <MapPin className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-clox-ink">
                        {[pickupSuburb, pickupState].filter(Boolean).join(' ') || 'Pickup'} →{' '}
                        {[dropoffSuburb, dropoffState].filter(Boolean).join(' ') || 'Dropoff'}
                        {routePreviewStops.length > 2
                          ? ` (${routePreviewStops.length} stops)`
                          : ''}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-clox-mute">
                        {routeEstimate?.distanceKm != null ? (
                          <span className="font-medium text-clox-ink">
                            {Math.round(routeEstimate.distanceKm).toLocaleString()} km
                          </span>
                        ) : null}
                        {routeEstimate?.durationMinutes != null && routeEstimate.durationMinutes > 0 ? (
                          <span>
                            · ~
                            {routeEstimate.durationMinutes >= 60
                              ? `${Math.floor(routeEstimate.durationMinutes / 60)}h ${Math.round(routeEstimate.durationMinutes % 60)}m`
                              : `${Math.round(routeEstimate.durationMinutes)} min`}
                          </span>
                        ) : null}
                        {routeEstimate?.hasToll ? (
                          <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                            {t('jobs.routeHasToll', { defaultValue: 'Toll road' })}
                          </span>
                        ) : null}
                        {routeSuggestStatus === 'loading' ? (
                          <span className="inline-flex items-center gap-1 text-clox-orange">
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                            {t('jobs.routeUpdating', { defaultValue: 'Updating…' })}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-expanded={isMapExpanded}
                    aria-controls="job-route-preview-map"
                    onClick={() => setIsMapExpanded((prev) => !prev)}
                    className="shrink-0 rounded-md border border-clox-border bg-clox-surface-alt px-2.5 py-1.5 text-xs font-semibold text-clox-ink transition-colors hover:border-clox-orange/60 hover:text-clox-orange focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange focus-visible:ring-offset-1"
                  >
                    {isMapExpanded
                      ? t('jobs.hideRouteMap', { defaultValue: 'Hide map' })
                      : t('jobs.expandRouteMap', { defaultValue: 'Show map' })}
                  </button>
                </div>

                {isMapExpanded ? (
                  <div id="job-route-preview-map" className="mt-3">
                    <div className="mb-1.5 flex items-center justify-between text-xs text-clox-mute">
                      <span className="font-medium text-clox-ink">
                        {t('jobs.routePreviewMapTitle', { defaultValue: 'Road route preview' })}
                      </span>
                      <span className="text-[11px] text-clox-mute">
                        {t('jobs.routePreviewDragHint', {
                          defaultValue: 'Drag pins to fine-tune exact gate/dock location',
                        })}
                      </span>
                    </div>
                    <RouteMap
                      encodedPolyline={routeEstimate?.encodedPolyline ?? null}
                      stops={routePreviewStops}
                      showLegend
                      draggableStops
                      onStopDragEnd={(stop, coords) => {
                        const key = stop.id;
                        if (!key) return;
                        const existingAddrKey =
                          stopCoordsRef.current[key]?.addressKey ??
                          makeStopAddressKey(
                            key === 'pickup' ? pickupState : dropoffState,
                            key === 'pickup' ? pickupPostcode : dropoffPostcode,
                            key === 'pickup' ? pickupSuburb : dropoffSuburb,
                          );
                        setPinnedStopCoord(key, coords, existingAddrKey);
                      }}
                      distanceKm={routeEstimate?.distanceKm ?? null}
                      durationMinutes={routeEstimate?.durationMinutes ?? null}
                      hasToll={routeEstimate?.hasToll ?? null}
                      className="h-64 sm:h-72"
                      ariaLabel={t('jobs.routePreviewMapTitle', { defaultValue: 'Road route preview' })}
                    />
                  </div>
                ) : null}
              </div>
            ) : routeSuggestStatus === 'error' ? (
              <Notice tone="warn" className="mb-4">
                <p className="text-xs">
                  {t('jobs.routePreviewUnavailable', {
                    defaultValue:
                      'Could not load the road route preview for these stops. Double-check suburb, state, and postcode, or enter distance manually below.',
                  })}
                </p>
              </Notice>
            ) : null}

            {routeEstimate ? (
              <div className="mb-4 rounded-clox-md border border-clox-border bg-clox-surface px-3.5 py-2.5 text-xs">
                <div className="space-y-0.5">
                  <p className="font-semibold text-clox-ink">
                    {pricingModel === 'HOURLY'
                      ? t('jobs.pricingSelectedHourly', { defaultValue: 'Pricing: Hourly' })
                      : t('jobs.pricingSelectedPerKm', { defaultValue: 'Pricing: Per-km' })}
                    {routeEstimate.recommendedPricingModel === pricingModel ? (
                      <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                        {t('jobs.pricingRecommendedBadge', { defaultValue: 'Recommended' })}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-clox-mute">
                    {isMultiStopLockedHourly
                      ? t('jobs.pricingRecMultiStop', {
                          defaultValue: 'Multi-stop runs use Hourly pricing (min 4 hrs) to cover stop and wait time.',
                        })
                      : isLinehaulLockedPerKm
                        ? t('jobs.pricingRecLinehaul', {
                            km: LINEHAUL_LOCK_KM,
                            defaultValue: `Linehaul runs over ${LINEHAUL_LOCK_KM} km use Per-km pricing.`,
                          })
                        : routeEstimate.recommendationReason === 'METRO_UNDER_100KM'
                          ? t('jobs.pricingRecMetro', {
                              defaultValue:
                                'Recommended: Hourly for metro runs (≤ 100 km). You can compare or switch on Truck & price.',
                            })
                          : t('jobs.pricingRecRegional', {
                              defaultValue:
                                'Recommended: Per-km for regional runs. You can compare or switch on Truck & price.',
                            })}
                  </p>
                </div>
              </div>
            ) : null}

            {pricingModel === 'PER_KM' &&
            (routeSuggestStatus === 'error' ||
              suggestedKm == null ||
              suggestedKm <= 0 ||
              showManualDistance) ? (
              <Field
                type="number"
                step="0.1"
                min={0.1}
                label={t('jobs.distanceKmLabel')}
                required
                hint={
                  routeSuggestStatus === 'loading'
                    ? t('jobs.distanceKmSuggesting', {
                        defaultValue: 'Suggesting distance from pickup and drop…',
                      })
                    : suggestedKm != null
                      ? t('jobs.distanceKmSuggested', { km: suggestedKm })
                      : routeSuggestStatus === 'error'
                        ? t('jobs.distanceKmSuggestFailed', {
                            defaultValue:
                              'Could not auto-suggest distance — enter the route km manually.',
                          })
                        : t('jobs.distanceKmHint')
                }
                error={form.formState.errors.distanceKm?.message}
                {...form.register('distanceKm', { valueAsNumber: true })}
              />
            ) : pricingModel === 'PER_KM' && suggestedKm != null && suggestedKm > 0 ? (
              <div className="mb-4 flex items-center justify-between text-xs text-clox-mute">
                <span>
                  {t('jobs.distanceAutoComputed', {
                    km: suggestedKm,
                    defaultValue: `Road distance auto-calculated: ${suggestedKm} km`,
                  })}
                </span>
                {routeEstimate?.routeSource !== 'valhalla' ? (
                  <button
                    type="button"
                    onClick={() => setShowManualDistance(true)}
                    className="font-medium text-clox-orange hover:underline"
                  >
                    {t('jobs.editDistanceManually', { defaultValue: 'Edit km manually' })}
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* Site Access & Loading Equipment (with route stops, informs truck selection) */}
            <div className="mb-6 mt-5 rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1">
              <div className="mb-4 border-b border-clox-border/60 pb-3">
                <h3 className="font-display text-sm font-semibold text-clox-ink">
                  {t('jobs.siteAccess.sectionTitle')}
                </h3>
                <p className="mt-1 text-xs text-clox-mute">
                  {t('jobs.siteAccess.sectionDesc')}
                </p>
              </div>
              <div className="space-y-4">
                <RadioCardGroup
                  name="siteManeuverability"
                  label={t('jobs.siteAccess.maneuverabilityLabel')}
                  required
                  error={form.formState.errors.siteManeuverability?.message}
                  value={form.watch('siteManeuverability')}
                  onChange={(next) =>
                    form.setValue(
                      'siteManeuverability',
                      next as 'TIGHT_STREET' | 'STANDARD_INDUSTRIAL' | 'WIDE_YARD',
                      { shouldValidate: true, shouldDirty: true },
                    )
                  }
                  options={[
                    {
                      value: 'TIGHT_STREET',
                      title: t('jobs.siteAccess.tightStreet'),
                      description: t('jobs.siteAccess.tightStreetDesc'),
                    },
                    {
                      value: 'STANDARD_INDUSTRIAL',
                      title: t('jobs.siteAccess.standardIndustrial'),
                      description: t('jobs.siteAccess.standardIndustrialDesc'),
                    },
                    {
                      value: 'WIDE_YARD',
                      title: t('jobs.siteAccess.wideYard'),
                      description: t('jobs.siteAccess.wideYardDesc'),
                    },
                  ]}
                />

                <RadioCardGroup
                  name="siteFacility"
                  label={t('jobs.siteAccess.facilityLabel')}
                  required
                  error={form.formState.errors.siteFacility?.message}
                  value={form.watch('siteFacility')}
                  onChange={(next) =>
                    form.setValue(
                      'siteFacility',
                      next as 'RAISED_DOCK' | 'GROUND_LEVEL' | 'FORKLIFT_REQUIRED',
                      { shouldValidate: true, shouldDirty: true },
                    )
                  }
                  options={[
                    {
                      value: 'RAISED_DOCK',
                      title: t('jobs.siteAccess.raisedDock'),
                      description: t('jobs.siteAccess.raisedDockDesc'),
                    },
                    {
                      value: 'GROUND_LEVEL',
                      title: t('jobs.siteAccess.groundLevel'),
                      description: t('jobs.siteAccess.groundLevelDesc'),
                    },
                    {
                      value: 'FORKLIFT_REQUIRED',
                      title: t('jobs.siteAccess.forkliftRequired'),
                      description: t('jobs.siteAccess.forkliftRequiredDesc'),
                    },
                  ]}
                />
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-clox-ink">
                      {t('jobs.induction.sectionTitle', {
                        defaultValue: 'Site Induction Link (optional)',
                      })}
                    </p>
                    <p className="mt-0.5 text-xs text-clox-mute">
                      {t('jobs.induction.sectionHint', {
                        defaultValue:
                          'Share your third-party site induction link (e.g. Rapid Induct, Sitepass, Pegasus). Saved automatically per site for future jobs.',
                      })}
                    </p>
                  </div>
                  {savedSiteInductions.length > 0 ? (
                    <Select
                      label={t('jobs.induction.savedSitesLabel', {
                        defaultValue: 'Saved sites (auto-fill)',
                      })}
                      value=""
                      onChange={(e) => {
                        const chosen = savedSiteInductions.find((s) => s.id === e.target.value);
                        if (!chosen) return;
                        form.setValue('siteInductionUrl', chosen.inductionUrl, {
                          shouldValidate: true,
                          shouldDirty: true,
                        });
                        form.setValue('siteInductionNotes', chosen.inductionNotes ?? '', {
                          shouldDirty: true,
                        });
                        form.setValue(
                          'siteInductionMode',
                          chosen.defaultMode ?? 'REQUIRED_AFTER_AWARD',
                          { shouldDirty: true },
                        );
                        form.setValue(
                          'siteInductionDeadlineHours',
                          chosen.defaultDeadlineHours ?? 24,
                          { shouldDirty: true },
                        );
                      }}
                    >
                      <option value="">
                        {t('jobs.induction.savedSitesPlaceholder', {
                          defaultValue: 'Choose a previously saved site…',
                        })}
                      </option>
                      {savedSiteInductions.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.siteLabel}
                        </option>
                      ))}
                    </Select>
                  ) : null}
                  <Field
                    type="url"
                    label={t('jobs.induction.urlLabel', {
                      defaultValue: 'Third-party induction URL (https://)',
                    })}
                    placeholder="https://portal.rapidglobal.com/..."
                    error={form.formState.errors.siteInductionUrl?.message}
                    {...form.register('siteInductionUrl')}
                  />
                  <Field
                    type="url"
                    label={t('jobs.induction.dropoffUrlLabel', {
                      defaultValue: 'Delivery site induction URL (optional — if different from pickup)',
                    })}
                    placeholder="https://..."
                    error={form.formState.errors.dropoffInductionUrl?.message}
                    {...form.register('dropoffInductionUrl')}
                  />
                  {form.watch('siteInductionUrl')?.trim() ? (
                    <>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Select
                          label={t('jobs.induction.modeLabel', {
                            defaultValue: 'Induction workflow',
                          })}
                          {...form.register('siteInductionMode')}
                        >
                          <option value="REQUIRED_AFTER_AWARD">
                            {t('jobs.induction.modeAfterAward', {
                              defaultValue: 'Required after award (Default)',
                            })}
                          </option>
                          <option value="SHORTLIST_FIRST">
                            {t('jobs.induction.modeShortlistFirst', {
                              defaultValue: 'Shortlist first (High-risk sites)',
                            })}
                          </option>
                        </Select>
                        <Select
                          label={t('jobs.induction.deadlineLabel', {
                            defaultValue: 'Completion deadline',
                          })}
                          {...form.register('siteInductionDeadlineHours', { valueAsNumber: true })}
                        >
                          <option value={12}>
                            {t('jobs.induction.deadline12h', {
                              defaultValue: '12 hours before pickup',
                            })}
                          </option>
                          <option value={24}>
                            {t('jobs.induction.deadline24h', {
                              defaultValue: '24 hours before pickup (Default)',
                            })}
                          </option>
                          <option value={48}>
                            {t('jobs.induction.deadline48h', {
                              defaultValue: '48 hours before pickup',
                            })}
                          </option>
                        </Select>
                      </div>
                      <Field
                        label={t('jobs.induction.notesLabel', {
                          defaultValue: 'Site induction instructions (optional)',
                        })}
                        placeholder={t('jobs.induction.notesPlaceholder', {
                          defaultValue: 'e.g. Complete 24 hrs prior; bring hi-vis & steel-cap boots',
                        })}
                        error={form.formState.errors.siteInductionNotes?.message}
                        {...form.register('siteInductionNotes')}
                      />
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          </>
        ) : null}

        {step === 'load' ? (
          <>
            {/* CLOX Load Types — one non-DG parent + optional DG; subtypes nest inside selected cards */}
            <div className="mb-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-clox-ink">
                    {t('loadTypes.title', { defaultValue: 'Type of Load' })}
                  </h3>
                  <p className="mt-0.5 text-xs text-clox-mute">
                    {t('loadTypes.subtitle', {
                      defaultValue:
                        'Choose one freight category (optional Dangerous Goods). A sub-type is selected by default — change it if needed before continuing.',
                    })}
                  </p>
                </div>
                <span className="text-[11px] font-medium text-clox-mute">
                  {loadTypes.length} {t('selected', { defaultValue: 'selected' })}
                </span>
              </div>
              {form.formState.errors.loadTypes?.message ? (
                <Notice tone="error" className="mt-2 text-xs">
                  {form.formState.errors.loadTypes.message}
                </Notice>
              ) : null}
              {form.formState.errors.loadTypeSubtypes?.message ? (
                <Notice tone="error" className="mt-2 text-xs">
                  {form.formState.errors.loadTypeSubtypes.message}
                </Notice>
              ) : null}

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-2 sm:gap-2.5 lg:grid-cols-3">
                {CLOX_LOAD_TYPES.map((lt) => {
                  const isChecked = loadTypes.includes(lt.code);
                  const selectedSubtypeCount = isChecked
                    ? loadTypeSubtypes.filter((s) => subtypeParentCode(s) === lt.code).length
                    : 0;
                  const needsSubtypeNudge = isChecked && selectedSubtypeCount === 0;
                  return (
                    <div
                      key={lt.code}
                      className={cn(
                        'flex flex-col rounded-clox-md border p-3 text-left transition-all duration-150',
                        isChecked
                          ? 'col-span-full border-[#f26e22] bg-clox-surface shadow-sm ring-1 ring-[#f26e22]'
                          : 'border-clox-border bg-clox-surface hover:border-slate-300 dark:hover:border-slate-600',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const next = nextLoadTypesOnParentToggle(loadTypes, lt.code, !isChecked);
                          const nextSubs = ensureDefaultSubtypesForParents(next, loadTypeSubtypes);
                          form.setValue('loadTypes', next, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                          form.setValue('loadTypeSubtypes', nextSubs, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                          form.setValue('loadDg', next.includes('DG'));
                        }}
                        className="group flex w-full flex-col items-start text-left"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'text-xs font-semibold',
                                isChecked ? 'text-[#f26e22] dark:text-[#ff8f4d]' : 'text-clox-ink',
                              )}
                            >
                              {t(lt.nameKey, { defaultValue: lt.defaultName })}
                            </span>
                            {needsSubtypeNudge ? (
                              <span className="rounded border border-clox-border bg-clox-surface-alt px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-clox-ink">
                                {t('loadTypes.subtypesAddDetail', {
                                  defaultValue: 'Add detail',
                                })}
                              </span>
                            ) : null}
                          </div>
                          <div
                            className={cn(
                              'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                              isChecked
                                ? 'border-[#f26e22] bg-[#f26e22] text-white'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800',
                            )}
                          >
                            {isChecked ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                          </div>
                        </div>
                        <p className="mt-1 hidden text-[11px] leading-snug text-clox-mute sm:block">
                          {t(lt.descKey, { defaultValue: lt.defaultDesc })}
                        </p>
                      </button>

                      {isChecked ? (
                        <div className="mt-3 border-t border-clox-border pt-3">
                          <p className="text-xs font-semibold text-clox-ink">
                            {t('loadTypes.subtypesFor', {
                              name: t(lt.nameKey, { defaultValue: lt.defaultName }),
                              defaultValue: `Sub-types · ${lt.defaultName}`,
                            })}
                          </p>
                          <p className="mt-1 text-[11px] text-clox-mute">
                            {t('loadTypes.subtypesSelectedCount', {
                              count: selectedSubtypeCount,
                              defaultValue: '{{count}} sub-type(s) selected',
                            })}
                          </p>
                          <p className="mt-1 text-[11px] text-clox-mute">
                            {t('loadTypes.subtypesHint', {
                              defaultValue:
                                'At least one sub-type is required. Change the default if it is not the closest match.',
                            })}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {lt.subtypes.map((st) => {
                              const selected = loadTypeSubtypes.includes(st.code);
                              return (
                                <label
                                  key={st.code}
                                  className={cn(
                                    'inline-flex cursor-pointer items-center gap-2 rounded-clox-sm border px-2.5 py-1.5 text-[11px] transition-colors',
                                    selected
                                      ? 'border-[#f26e22] bg-clox-surface-alt text-clox-ink'
                                      : 'border-clox-border bg-clox-surface text-clox-ink hover:border-slate-300 dark:hover:border-slate-600',
                                  )}
                                >
                                  <ChoiceCheckbox
                                    checked={selected}
                                    onChange={() => {
                                      const nextSubs = nextLoadTypeSubtypesOnToggle(
                                        loadTypeSubtypes,
                                        st.code,
                                        !selected,
                                      );
                                      // Do not allow clearing the last subtype for this parent.
                                      if (
                                        selected &&
                                        !nextSubs.some((s) => subtypeParentCode(s) === lt.code)
                                      ) {
                                        return;
                                      }
                                      form.setValue('loadTypeSubtypes', nextSubs, {
                                        shouldDirty: true,
                                        shouldValidate: true,
                                      });
                                    }}
                                    className="mt-0"
                                  />
                                  <span className="whitespace-nowrap font-medium leading-snug">
                                    {t(st.nameKey, { defaultValue: st.defaultName })}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {loadTypes.includes('OVERSIZE') ? (
                <Notice tone="warn" className="mt-3 text-xs">
                  <strong>Oversize Alert:</strong> Flatbed trailer or extendable vehicle required. Permits or pilot escort may apply.
                </Notice>
              ) : null}
              {loadTypes.includes('STEEL') ? (
                <Notice tone="info" className="mt-3 text-xs">
                  <strong>Steel Restraint:</strong> Heavy transport chains and NHVR-compliant load restraints required.
                </Notice>
              ) : null}
              {loadTypes.includes('REEFER') ? (
                <Notice tone="info" className="mt-3 text-xs">
                  <strong>Refrigeration:</strong> Carrier must provide continuous temperature-controlled vehicle.
                </Notice>
              ) : null}
              {loadTypes.includes('LIQUID') ? (
                <Notice tone="warn" className="mt-3 text-xs">
                  <strong>Liquid Freight:</strong> Spill containment and certified bunding equipment required.
                </Notice>
              ) : null}
              {loadTypes.includes('CONTAINERS') ? (
                <Notice tone="info" className="mt-3 text-xs">
                  <strong>Wharf Access:</strong> Port terminal access and 1-Stop vehicle booking slot required.
                </Notice>
              ) : null}
            </div>

            {/* Dangerous Goods Document Upload */}
            {loadTypes.includes('DG') && guest ? (
              <Notice tone="info" className="mb-6 text-xs">
                {t('jobs.dgGuestNotice', {
                  defaultValue:
                    'Dangerous Goods: you will attach the DG declaration / SDS right after you register, before the job is published.',
                })}
              </Notice>
            ) : null}
            {loadTypes.includes('DG') && !guest ? (
              <div className="mb-6 rounded-clox-md border border-amber-300/60 bg-amber-50/50 dark:border-amber-900/50 dark:bg-amber-950/20 p-4">
                <FileInput
                  className="mb-0"
                  label={t('jobs.dgDocUploadLabel', {
                    defaultValue: 'Dangerous Goods (DG) Declaration / SDS Document',
                  })}
                  hint={t('jobs.dgDocUploadHint', {
                    defaultValue:
                      'Upload the DG transport declaration or Safety Data Sheet (PDF or image). Only DG-licensed carriers will be eligible to bid.',
                  })}
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  fileName={dgDocFilename}
                  disabled={dgUploading}
                  error={form.formState.errors.dgDocumentId?.message}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleDgUpload(file);
                  }}
                />
                {dgUploading ? (
                  <p className="mt-1 text-xs text-clox-mute">{t('uploading', { defaultValue: 'Uploading…' })}</p>
                ) : null}
                {dgDocumentId ? (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-clox-sm border border-clox-border bg-clox-surface p-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <FileText className="h-4 w-4 shrink-0 text-clox-orange" />
                      <p className="truncate font-medium text-[var(--status-ok)]" title={dgDocFilename || undefined}>
                        ✓ {dgDocFilename || t('jobs.dgDocAttached', { defaultValue: 'DG document attached' })}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="shrink-0 px-2 py-1 text-xs"
                      onClick={() =>
                        void openDocumentContent(dgDocumentId).catch((err) =>
                          toast.error(getErrorDetail(err)),
                        )
                      }
                    >
                      {t('jobs.viewDgDoc', { defaultValue: 'View Document' })}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="mt-6 mb-4">
              <h3 className="text-sm font-semibold text-clox-ink">
                {t('jobs.cargoDimensionsTitle', { defaultValue: 'Cargo Dimensions & Weight' })}
              </h3>
              <p className="mt-0.5 text-xs text-clox-mute">
                {t('jobs.cargoDimensionsSubtitle', {
                  defaultValue:
                    'Enter cargo weight and bounding dimensions to compute chargeable weight and suitable vehicles.',
                })}
              </p>
              <div className="mt-3 rounded-clox-md border border-clox-border bg-clox-surface-alt p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-clox-mute">
                  {t('jobs.cargoPresetsTitle', { defaultValue: 'Quick AU freight presets' })}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {AU_CARGO_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        const qty = typeof presetQty === 'number' && presetQty >= 1 ? presetQty : 1;
                        const unitKg =
                          typeof presetUnitKg === 'number' && presetUnitKg > 0
                            ? presetUnitKg
                            : preset.defaultUnitKg;
                        const totalKg = Math.round(qty * unitKg * 10) / 10;
                        setPresetQty(qty);
                        setPresetUnitKg(unitKg);
                        form.setValue('lengthCm', preset.lengthCm, { shouldValidate: true, shouldDirty: true });
                        form.setValue('widthCm', preset.widthCm, { shouldValidate: true, shouldDirty: true });
                        form.setValue('heightCm', preset.heightCm, { shouldValidate: true, shouldDirty: true });
                        applySingleStopWeight(totalKg);
                      }}
                      className="rounded-full border border-clox-border bg-clox-surface px-2.5 py-1 text-xs font-medium text-clox-ink transition hover:border-clox-orange hover:text-clox-orange"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                  <label className="inline-flex items-center gap-1.5 text-clox-mute">
                    <span>{t('jobs.cargoPresetQty', { defaultValue: 'Qty' })}</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={999}
                      step={1}
                      value={presetQty}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (!raw) {
                          setPresetQty('');
                          return;
                        }
                        const parsed = Math.floor(Number(raw));
                        if (!Number.isFinite(parsed) || parsed < 1) {
                          setPresetQty('');
                          return;
                        }
                        const clamped = Math.min(999, parsed);
                        setPresetQty(clamped);
                        if (typeof presetUnitKg === 'number' && presetUnitKg > 0) {
                          const totalKg = Math.round(clamped * presetUnitKg * 10) / 10;
                          applySingleStopWeight(totalKg);
                        }
                      }}
                      onBlur={() => {
                        if (presetQty === '' || presetQty < 1) {
                          setPresetQty(1);
                          if (typeof presetUnitKg === 'number' && presetUnitKg > 0) {
                            applySingleStopWeight(Math.round(presetUnitKg * 10) / 10);
                          }
                        }
                      }}
                      className="w-20 rounded border border-clox-border bg-clox-surface px-2 py-1 font-mono text-clox-ink"
                    />
                  </label>
                  <span className="text-clox-faint">×</span>
                  <label className="inline-flex items-center gap-1.5 text-clox-mute">
                    <span>{t('jobs.cargoPresetUnitKg', { defaultValue: 'Unit kg' })}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0.5}
                      step="0.5"
                      placeholder="kg"
                      value={presetUnitKg}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (!raw) {
                          setPresetUnitKg('');
                          return;
                        }
                        const nextUnit = Number(raw);
                        if (Number.isFinite(nextUnit) && nextUnit > 0) {
                          setPresetUnitKg(nextUnit);
                          const effectiveQty =
                            typeof presetQty === 'number' && presetQty >= 1 ? presetQty : 1;
                          const totalKg = Math.round(effectiveQty * nextUnit * 10) / 10;
                          applySingleStopWeight(totalKg);
                        }
                      }}
                      className="w-24 rounded border border-clox-border bg-clox-surface px-2 py-1 font-mono text-clox-ink"
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Total / max cargo weight (entered once at job level) */}
            <Field
              type="number"
              step="0.1"
              min={0.1}
              label={t('jobs.totalWeightKgLabel', {
                defaultValue: 'Total cargo weight (kg)',
              })}
              required
              hint={t('jobs.totalWeightKgHint', {
                defaultValue: 'Total weight of the freight to be picked up and delivered.',
              })}
              error={form.formState.errors.pickupWeightKg?.message}
              {...form.register('pickupWeightKg', {
                valueAsNumber: true,
                onChange: (e) => {
                  const raw = e.target.value.trim();
                  const nextVal = raw === '' ? Number.NaN : Number(raw);
                  if (Number.isFinite(nextVal) && nextVal > 0) {
                    form.setValue('dropoffWeightKg', nextVal, { shouldValidate: false });
                    form.setValue('deadWeightKg', nextVal, { shouldValidate: false });
                  } else {
                    form.setValue('dropoffWeightKg', nextVal, { shouldValidate: false });
                    form.setValue('deadWeightKg', nextVal, { shouldValidate: false });
                  }
                },
              })}
            />
            <div className="grid grid-cols-3 gap-2">
              <Field
                type="number"
                label={t('validation.lengthLabel')}
                required
                error={form.formState.errors.lengthCm?.message}
                {...form.register('lengthCm', { valueAsNumber: true })}
              />
              <Field
                type="number"
                label={t('validation.widthLabel')}
                required
                error={form.formState.errors.widthCm?.message}
                {...form.register('widthCm', { valueAsNumber: true })}
              />
              <Field
                type="number"
                label={t('validation.heightLabel')}
                required
                error={form.formState.errors.heightCm?.message}
                {...form.register('heightCm', { valueAsNumber: true })}
              />
            </div>
            <StopLoadProfileSummary
              isMultiStop={isMultiStop}
              loadProfile={liveLoadProfile}
              deadWeightKg={cargoForRecommend.deadWeightKg}
              chargeableKg={localChargeable}
              recommendedVehicleClass={recommend.data?.recommendedVehicleClass}
            />
            {cargoOverLimit && localChargeable != null ? (
              <Notice tone="error" className="mb-4">
                {t('validation.chargeableOverLimit', {
                  kg: localChargeable.toFixed(1),
                  max: MAX_JOB_CHARGEABLE_WEIGHT_KG,
                })}
              </Notice>
            ) : null}
            {!cargoOverLimit && recommend.isError ? (
              <Notice tone="error" className="mb-4">
                {getErrorDetail(recommend.error)}
              </Notice>
            ) : null}
          </>
        ) : null}

        {step === 'truck' ? (
          <>
            {routeEstimate ? (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-clox-md border border-clox-border bg-clox-surface-alt px-3.5 py-2.5 text-xs">
                <div className="font-medium text-clox-ink">
                  {pickupSuburb || 'Pickup'} → {dropoffSuburb || 'Dropoff'}
                  {extraPickupsArray.fields.length + extraDropoffsArray.fields.length > 0
                    ? ` (+${extraPickupsArray.fields.length + extraDropoffsArray.fields.length} stop${extraPickupsArray.fields.length + extraDropoffsArray.fields.length > 1 ? 's' : ''})`
                    : ''}
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-clox-mute">
                  <span>{routeEstimate.distanceKm} km</span>
                  <span>· {routeEstimate.durationMinutes} min</span>
                  {routeEstimate.hasToll ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-sans text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                      {t('jobs.tollRoadBadge', { defaultValue: 'Toll road' })}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="mb-4">
              {isMultiStopLockedHourly || isLinehaulLockedPerKm ? (
                <div className="rounded-clox-md border border-clox-border bg-clox-surface p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-clox-ink">
                      {isMultiStopLockedHourly ? t('jobs.pricingHourly') : t('jobs.pricingPerKm')}
                    </p>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                      {t('jobs.pricingLockedBadge', { defaultValue: 'Required for this route' })}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-clox-mute">
                    {isMultiStopLockedHourly
                      ? t('jobs.pricingLockedMultiStopHint', {
                          defaultValue:
                            'Multi-stop bookings use Hourly pricing (minimum 4 hours) to cover stop and wait time.',
                        })
                      : t('jobs.pricingLockedLinehaulHint', {
                          km: LINEHAUL_LOCK_KM,
                          defaultValue: `Single-stop linehaul runs over ${LINEHAUL_LOCK_KM} km use Per-km pricing.`,
                        })}
                  </p>
                </div>
              ) : (
                <RadioCardGroup
                  name="pricingModel"
                  label={t('validation.pricingModelLabel')}
                  required
                  error={form.formState.errors.pricingModel?.message}
                  value={pricingModel}
                  onChange={(next) => {
                    pricingManuallySelectedRef.current = true;
                    form.setValue('pricingModel', next, { shouldValidate: true, shouldDirty: true });
                  }}
                  options={[
                    {
                      value: 'PER_KM',
                      title:
                        routeEstimate?.recommendedPricingModel === 'PER_KM'
                          ? `${t('jobs.pricingPerKm')} · ${t('jobs.pricingRecommendedBadge', { defaultValue: 'Recommended' })}`
                          : t('jobs.pricingPerKm'),
                      description: t('jobs.pricingPerKmHint'),
                    },
                    {
                      value: 'HOURLY',
                      title:
                        routeEstimate?.recommendedPricingModel === 'HOURLY'
                          ? `${t('jobs.pricingHourly')} · ${t('jobs.pricingRecommendedBadge', { defaultValue: 'Recommended' })}`
                          : t('jobs.pricingHourly'),
                      description: t('jobs.pricingHourlyHint'),
                    },
                  ]}
                />
              )}
            </div>

            <JobRateFloorPanel
              className="mb-4"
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
            />

            {pricingModel === 'HOURLY' ? (
              <Notice
                tone="info"
                className="mb-4"
                title={t('jobs.hourlyMinimumTitle', {
                  defaultValue: 'Hourly Basis Pricing & Minimum Charge',
                })}
              >
                <p>
                  {t('jobs.hourlyMinimumBody', {
                    defaultValue: `Minimum hourly base charge: $${(
                      (routeEstimate?.minChargeIncGstCents ??
                        Math.max(
                          routeEstimate?.minBaseCents ?? 20_000,
                          (routeEstimate?.minBillableHours ?? 4) *
                            (routeEstimate?.hourlyRateCents ?? 8_000),
                        )) / 100
                    ).toFixed(2)} inc GST (${routeEstimate?.minBillableHours ?? 4}-hour minimum @ $${(
                      (routeEstimate?.hourlyRateCents ?? 8_000) / 100
                    ).toFixed(2)}/hr inc GST; platform base floor $${(
                      (routeEstimate?.minBaseCents ?? 20_000) / 100
                    ).toFixed(2)} inc GST). After ${routeEstimate?.minBillableHours ?? 4} hours, time is billed in 15-minute increments.`,
                  })}
                </p>
                <p className="mt-1.5 text-xs">
                  {routeEstimate?.billableHours != null ? (
                    <span className="mt-1 block font-semibold">
                      {routeEstimate.estimateExGstCents != null && routeEstimate.estimateIncGstCents != null
                        ? t('jobs.hourlyLiveEstimateExInc', {
                            defaultValue: `Estimated from stops: ${routeEstimate.billableHours} billable hrs (~${routeEstimate.distanceKm} km, ${routeEstimate.durationMinutes} min) · Est. ${formatDollars(routeEstimate.estimateExGstCents)} ex GST (${formatDollars(routeEstimate.estimateIncGstCents)} inc GST)`,
                            hours: routeEstimate.billableHours,
                            km: routeEstimate.distanceKm,
                            mins: routeEstimate.durationMinutes,
                            amountEx: formatDollars(routeEstimate.estimateExGstCents),
                            amountInc: formatDollars(routeEstimate.estimateIncGstCents),
                          })
                        : t('jobs.hourlyLiveEstimate', {
                            defaultValue: `Estimated from stops: ${routeEstimate.billableHours} billable hrs (~${routeEstimate.distanceKm} km, ${routeEstimate.durationMinutes} min) · Est. ${formatDollars(routeEstimate.estimateIncGstCents ?? Math.max(routeEstimate.minBaseCents ?? 20_000, routeEstimate.billableHours * (routeEstimate.hourlyRateCents ?? 8_000)))} inc GST`,
                            hours: routeEstimate.billableHours,
                            km: routeEstimate.distanceKm,
                            mins: routeEstimate.durationMinutes,
                            amount: (
                              (routeEstimate.estimateIncGstCents ??
                                Math.max(
                                  routeEstimate.minBaseCents ?? 20_000,
                                  routeEstimate.billableHours * (routeEstimate.hourlyRateCents ?? 8_000),
                                )) / 100
                            ).toFixed(2),
                          })}
                    </span>
                  ) : null}
                  {routeEstimate?.estimateRange &&
                  routeEstimate.estimateRange.maxIncGstCents >
                    routeEstimate.estimateRange.minIncGstCents ? (
                    <span className="mt-1 block text-xs">
                      {routeEstimate.estimateRange.minExGstCents != null &&
                      routeEstimate.estimateRange.maxExGstCents != null
                        ? t('jobs.estimateRangeExIncHint', {
                            defaultValue:
                              'Typical range: {{minEx}} – {{maxEx}} ex GST ({{minInc}} – {{maxInc}} inc GST). Final price is the accepted bid.',
                            minEx: formatDollars(routeEstimate.estimateRange.minExGstCents),
                            maxEx: formatDollars(routeEstimate.estimateRange.maxExGstCents),
                            minInc: formatDollars(routeEstimate.estimateRange.minIncGstCents),
                            maxInc: formatDollars(routeEstimate.estimateRange.maxIncGstCents),
                          })
                        : t('jobs.estimateRangeHint', {
                            defaultValue:
                              'Typical range for this load class vs next larger vehicle: {{min}} – {{max}} inc GST (guidance; final price is the accepted bid).',
                            min: formatDollars(routeEstimate.estimateRange.minIncGstCents),
                            max: formatDollars(routeEstimate.estimateRange.maxIncGstCents),
                          })}
                    </span>
                  ) : null}
                </p>
              </Notice>
            ) : null}

            {pricingModel === 'PER_KM' ? (
              <>
                {routeEstimate?.estimateRange &&
                routeEstimate.estimateRange.maxIncGstCents >
                  routeEstimate.estimateRange.minIncGstCents ? (
                  <p className="mb-3 text-xs text-clox-mute">
                    {routeEstimate.estimateRange.minExGstCents != null &&
                    routeEstimate.estimateRange.maxExGstCents != null
                      ? t('jobs.estimateRangeExIncHint', {
                          defaultValue:
                            'Typical range: {{minEx}} – {{maxEx}} ex GST ({{minInc}} – {{maxInc}} inc GST). Final price is the accepted bid.',
                          minEx: formatDollars(routeEstimate.estimateRange.minExGstCents),
                          maxEx: formatDollars(routeEstimate.estimateRange.maxExGstCents),
                          minInc: formatDollars(routeEstimate.estimateRange.minIncGstCents),
                          maxInc: formatDollars(routeEstimate.estimateRange.maxIncGstCents),
                        })
                      : t('jobs.estimateRangeHint', {
                          defaultValue:
                            'Typical range for this load class vs next larger vehicle: {{min}} – {{max}} inc GST (guidance; final price is the accepted bid).',
                          min: formatDollars(routeEstimate.estimateRange.minIncGstCents),
                          max: formatDollars(routeEstimate.estimateRange.maxIncGstCents),
                        })}
                  </p>
                ) : routeEstimate?.estimateIncGstCents != null ? (
                  <p className="mb-3 text-xs text-clox-mute">
                    {routeEstimate.estimateExGstCents != null
                      ? t('jobs.estimateForClassExIncHint', {
                          defaultValue:
                            'Estimated {{amountEx}} ex GST ({{amountInc}} inc GST) for class {{class}} (final price is the accepted bid).',
                          amountEx: formatDollars(routeEstimate.estimateExGstCents),
                          amountInc: formatDollars(routeEstimate.estimateIncGstCents),
                          class: routeEstimate.pricingVehicleClass ?? minVehicleClass ?? '—',
                        })
                      : t('jobs.estimateForClassHint', {
                          defaultValue:
                            'Estimated {{amount}} inc GST for class {{class}} (final price is the accepted bid).',
                          amount: formatDollars(routeEstimate.estimateIncGstCents),
                          class: routeEstimate.pricingVehicleClass ?? minVehicleClass ?? '—',
                        })}
                  </p>
                ) : null}
              </>
            ) : null}

            {/* Vehicle Recommendation & Selection Grid */}
            <div className="mt-6 mb-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-clox-ink">
                    {t('jobs.vehicleSelectionTitle', { defaultValue: 'Vehicle Recommendation & Selection' })}
                  </h3>
                  <p className="mt-0.5 text-xs text-clox-mute">
                    {t('jobs.vehicleSelectionSubtitle', {
                      defaultValue:
                        'Available fleet vehicle classes. Smaller classes are disabled when your cargo exceeds their limits.',
                    })}
                  </p>
                </div>
                {localChargeable != null && localChargeable > 0 ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Chargeable: {localChargeable.toFixed(1)} kg
                  </span>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {(
                  [
                    ['suitable', `Suitable (${suitableVehicleCount})`],
                    ['all', `All (${vehicleSpecs.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={vehicleFilter === key}
                    onClick={() => setVehicleFilter(key)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange focus-visible:ring-offset-1',
                      vehicleFilter === key
                        ? 'border-clox-orange bg-clox-orange text-white'
                        : 'border-clox-border bg-clox-surface text-clox-mute hover:text-clox-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
                {recommend.isFetching ? (
                  <span
                    className="inline-flex items-center gap-1.5 text-xs text-clox-mute"
                    role="status"
                    aria-live="polite"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-clox-orange" aria-hidden />
                    {t('jobs.updatingRecommendations', {
                      defaultValue: 'Updating recommendations…',
                    })}
                  </span>
                ) : null}
              </div>

              {vehicleRevalidatedNotice ? (
                <Notice tone="info" className="mt-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{vehicleRevalidatedNotice}</span>
                    <button
                      type="button"
                      onClick={() => setVehicleRevalidatedNotice(null)}
                      className="font-semibold text-clox-orange hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange rounded-xs"
                    >
                      {t('dismiss', { defaultValue: 'Dismiss' })}
                    </button>
                  </div>
                </Notice>
              ) : null}

              {!cargoOverLimit && recommend.isError ? (
                <Notice tone="warn" className="mt-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {t('jobs.recommendRefreshFailed', {
                        defaultValue:
                          'Could not refresh vehicle recommendations. Please retry or select a suitable class below.',
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() => void recommend.refetch()}
                      className="inline-flex items-center gap-1 font-semibold text-clox-orange hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange rounded-xs"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden />
                      {t('retry', { defaultValue: 'Retry' })}
                    </button>
                  </div>
                </Notice>
              ) : null}

              {vehicleFilter === 'suitable' && !recommend.isFetching && suitableVehicleCount === 0 ? (
                <Notice tone="warn" className="mt-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {t('jobs.noSuitableVehicles', {
                        defaultValue:
                          'No standard vehicle class matches your current weight or dimensions. Review cargo limits or view all classes to see constraints.',
                      })}
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setVehicleFilter('all')}
                        className="font-semibold text-clox-orange hover:underline"
                      >
                        {t('jobs.showAllVehicles', { defaultValue: 'Show all classes' })}
                      </button>
                      <button
                        type="button"
                        onClick={() => void goToStep('load')}
                        className="font-semibold text-clox-ink hover:underline"
                      >
                        {t('jobs.editLoadStep', { defaultValue: 'Edit load' })}
                      </button>
                    </div>
                  </div>
                </Notice>
              ) : null}

              {routeEstimate?.estimateRange &&
              routeEstimate.estimateRange.maxIncGstCents >
                routeEstimate.estimateRange.minIncGstCents ? (
                <Notice tone="info" className="mt-3 text-xs">
                  {t('jobs.estimateRangeHint', {
                    defaultValue:
                      'Typical range for this load class vs next larger vehicle: {{min}} – {{max}} inc GST (guidance; final price is the accepted bid).',
                    min: formatDollars(routeEstimate.estimateRange.minIncGstCents),
                    max: formatDollars(routeEstimate.estimateRange.maxIncGstCents),
                  })}
                  {routeEstimate.pricingVehicleClass || minVehicleClass ? (
                    <span className="mt-1 block text-clox-mute">
                      {t('jobs.estimateForClassHint', {
                        defaultValue:
                          'Estimated {{amount}} inc GST for class {{class}} (final price is the accepted bid).',
                        amount: formatDollars(routeEstimate.estimateIncGstCents ?? 0),
                        class:
                          routeEstimate.pricingVehicleClass ??
                          minVehicleClass ??
                          recommend.data?.recommendedVehicleClass ??
                          '—',
                      })}
                    </span>
                  ) : null}
                </Notice>
              ) : routeEstimate?.estimateIncGstCents != null ? (
                <p className="mt-3 text-xs text-clox-mute">
                  {t('jobs.estimateForClassHint', {
                    defaultValue:
                      'Estimated {{amount}} inc GST for class {{class}} (final price is the accepted bid).',
                    amount: formatDollars(routeEstimate.estimateIncGstCents),
                    class:
                      routeEstimate.pricingVehicleClass ??
                      minVehicleClass ??
                      recommend.data?.recommendedVehicleClass ??
                      '—',
                  })}
                </p>
              ) : null}

              <div
                role="radiogroup"
                aria-label={t('jobs.vehicleSelectionTitle', {
                  defaultValue: 'Vehicle Recommendation & Selection',
                })}
                aria-busy={recommend.isFetching}
                className={cn(
                  'mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 transition-opacity',
                  recommend.isFetching && 'opacity-70',
                )}
              >
                {vehicleSpecs.map((v) => {
                  const recommendedCode =
                    cargoOverLimit || recommend.isFetching
                      ? undefined
                      : recommend.data?.recommendedVehicleClass;
                  const recRank = recommendedCode ? (vehicleRankMap[recommendedCode] ?? 1) : 1;
                  const isRecommended = recommendedCode === v.code;

                  const weight =
                    localClassWeightKg ?? localChargeable ?? cargoForRecommend.deadWeightKg;
                  const weightOk = weight > 0 ? v.maxChargeableWeightKg >= weight : true;
                  const lengthOk = cargoForRecommend.lengthCm > 0 ? v.maxLengthCm >= cargoForRecommend.lengthCm : true;
                  const widthOk = cargoForRecommend.widthCm > 0 ? v.maxWidthCm >= cargoForRecommend.widthCm : true;
                  const heightOk = cargoForRecommend.heightCm > 0 ? v.maxHeightCm >= cargoForRecommend.heightCm : true;
                  const dimsOk = lengthOk && widthOk && heightOk;
                  const rankOk = recommendedCode ? v.rank >= recRank : true;

                  const isApplicable = weightOk && dimsOk && rankOk;
                  const isSelected = (minVehicleClass || recommendedCode) === v.code;

                  if (vehicleFilter === 'suitable' && !isApplicable) return null;

                  let reason = '';
                  if (!weightOk) {
                    reason = `Exceeds max payload (${v.maxChargeableWeightKg.toLocaleString()} kg max vs ${Math.round(weight).toLocaleString()} kg cargo)`;
                  } else if (!dimsOk) {
                    const parts: string[] = [];
                    if (!lengthOk) parts.push(`Length > ${v.maxLengthCm}cm`);
                    if (!widthOk) parts.push(`Width > ${v.maxWidthCm}cm`);
                    if (!heightOk) parts.push(`Height > ${v.maxHeightCm}cm`);
                    reason = `Cargo bay exceeded (${parts.join(', ')})`;
                  } else if (!rankOk) {
                    reason = `Smaller capacity class than recommended (${v.name} vs required ${recommendedCode || 'minimum'})`;
                  }

                  const selectVehicle = () => {
                    if (!isApplicable) return;
                    form.setValue('minVehicleClass', v.code, {
                      shouldValidate: true,
                      shouldDirty: true,
                    });
                    setVehicleRevalidatedNotice(null);
                  };

                  return (
                    <div
                      key={v.code}
                      role="radio"
                      aria-checked={isSelected}
                      aria-disabled={!isApplicable}
                      tabIndex={isApplicable ? 0 : -1}
                      onClick={selectVehicle}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectVehicle();
                        }
                      }}
                      className={cn(
                        'relative flex flex-col justify-between rounded-clox-md border p-3.5 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange focus-visible:ring-offset-2',
                        !isApplicable &&
                          'border-slate-300/80 bg-slate-100/90 dark:border-slate-800 dark:bg-slate-900/60 cursor-not-allowed shadow-none',
                        isApplicable &&
                          !isSelected &&
                          !isRecommended &&
                          'border-clox-border bg-clox-surface hover:border-clox-orange/60 hover:shadow-clox-1 cursor-pointer',
                        isApplicable &&
                          isRecommended &&
                          !isSelected &&
                          'border-2 border-emerald-500/90 bg-emerald-50/30 dark:border-emerald-500/70 dark:bg-emerald-950/20 shadow-xs cursor-pointer hover:border-emerald-600',
                        isApplicable &&
                          isSelected &&
                          'border-2 border-clox-orange ring-2 ring-clox-orange/20 bg-clox-orange/5 dark:bg-clox-orange/10 shadow-sm cursor-pointer',
                      )}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-1.5">
                              <span
                                className={cn(
                                  'text-sm font-bold',
                                  !isApplicable ? 'text-slate-700 dark:text-slate-300' : 'text-clox-ink',
                                )}
                              >
                                {v.name}
                              </span>
                              <span className="text-xs font-normal text-clox-mute">
                                ({v.subTitle})
                              </span>
                            </div>
                            <span className="text-[11px] text-clox-mute block mt-0.5">
                              Licence: {v.minLicence}
                            </span>
                          </div>

                          {!isApplicable ? (
                            <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/70 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/50">
                              ✕ {t('jobs.notApplicableBadge', { defaultValue: 'Not Suitable' })}
                            </span>
                          ) : isRecommended ? (
                            <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950/70 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60 shadow-2xs">
                              ★ {t('jobs.recommendedBadge', { defaultValue: 'Recommended' })}
                            </span>
                          ) : (
                            <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              ✓ {t('jobs.applicableBadge', { defaultValue: 'Suitable' })}
                            </span>
                          )}
                        </div>

                        {/* Weight & Bay Dimensions Specs Section */}
                        {isApplicable ? (
                          <div className="mt-2.5 rounded-md border border-clox-border/80 bg-clox-surface-alt/80 p-2.5">
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-clox-mute">
                                  Max Payload
                                </span>
                                <span className="block text-sm font-bold text-clox-ink mt-0.5">
                                  {v.maxChargeableWeightKg.toLocaleString()} kg
                                </span>
                              </div>
                              <div>
                                <span className="block text-[10px] font-semibold uppercase tracking-wider text-clox-mute">
                                  Cargo Bay
                                </span>
                                <span className="block text-xs font-semibold text-clox-ink mt-0.5 leading-tight">
                                  {v.maxLengthCm} × {v.maxWidthCm} × {v.maxHeightCm} cm
                                </span>
                              </div>
                            </div>

                            {weight > 0 ? (
                              <div className="mt-2 pt-2 border-t border-clox-border/60">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="text-clox-mute font-medium text-[11px]">Your Cargo:</span>
                                  <span className="font-bold text-clox-ink text-xs">
                                    {weight.toLocaleString(undefined, { maximumFractionDigits: 1 })} kg
                                    <span className="ml-1 text-[10px] font-normal text-clox-mute">
                                      ({Math.min(100, Math.round((weight / v.maxChargeableWeightKg) * 100))}% payload)
                                    </span>
                                  </span>
                                </div>
                                <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                                  <div
                                    className={cn(
                                      'h-full rounded-full transition-all duration-300',
                                      isSelected
                                        ? 'bg-clox-orange'
                                        : isRecommended
                                          ? 'bg-emerald-500'
                                          : 'bg-slate-500 dark:bg-slate-400',
                                    )}
                                    style={{
                                      width: `${Math.min(100, Math.max(5, (weight / v.maxChargeableWeightKg) * 100))}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <>
                            <div className="mt-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-2.5">
                              <div className="grid grid-cols-2 gap-2 text-xs">
                                <div>
                                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Max Payload
                                  </span>
                                  <span className="block text-sm font-bold text-slate-700 dark:text-slate-300 mt-0.5">
                                    {v.maxChargeableWeightKg.toLocaleString()} kg
                                  </span>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Cargo Bay
                                  </span>
                                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mt-0.5 leading-tight">
                                    {v.maxLengthCm} × {v.maxWidthCm} × {v.maxHeightCm} cm
                                  </span>
                                </div>
                              </div>
                            </div>

                            {reason ? (
                              <div className="mt-2 flex items-start gap-1.5 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-900/50 px-2.5 py-1.5 text-xs text-rose-700 dark:text-rose-300">
                                <AlertCircle className="h-4 w-4 shrink-0 text-rose-500 mt-0.5" />
                                <span className="font-medium leading-tight">{reason}</span>
                              </div>
                            ) : null}
                          </>
                        )}
                      </div>

                      {isApplicable ? (
                        <>
                          {(() => {
                            const cap = getPalletCapacityGuidance(v.code);
                            if (!cap) return null;
                            return (
                              <p className="mt-2 rounded bg-clox-surface-alt px-2 py-1 text-[10.5px] leading-snug text-clox-mute">
                                <span className="font-semibold text-clox-ink">Approximate capacity:</span>{' '}
                                {cap.standardRange} · {cap.mezzRange}
                              </p>
                            );
                          })()}
                          <div className="mt-3 flex items-center justify-between border-t border-clox-border/60 pt-2 text-xs">
                          <span
                            className={cn(
                              'text-xs font-semibold',
                              isSelected ? 'text-clox-orange dark:text-orange-400' : 'text-clox-mute',
                            )}
                          >
                            {isSelected
                              ? t('jobs.selectedVehicleClass', { defaultValue: '✓ Selected Vehicle Class' })
                              : t('jobs.clickToSelectVehicle', { defaultValue: 'Click to select this class' })}
                          </span>
                          <div
                            className={cn(
                              'h-4 w-4 rounded-full border flex items-center justify-center transition-colors',
                              isSelected
                                ? 'border-clox-orange bg-clox-orange text-white'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800',
                            )}
                          >
                            {isSelected ? <div className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                          </div>
                        </div>
                        </>
                      ) : (
                        <div className="mt-3 flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="text-[11px] font-medium">
                            {t('jobs.vehicleNotAvailable', { defaultValue: 'Not suitable for this cargo' })}
                          </span>
                          <span className="text-[10px] uppercase font-semibold text-slate-400 dark:text-slate-500 tracking-wider">
                            Ineligible
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {(() => {
                const activeClass = minVehicleClass || recommend.data?.recommendedVehicleClass || '';
                if (!isTrailerEquipmentClass(activeClass)) return null;
                const cap = getPalletCapacityGuidance(activeClass);
                return (
                  <CollapsibleSection
                    className="mt-5 shadow-clox-1"
                    title={t('jobs.trailerEquipmentTitle', {
                      defaultValue: 'Trailer Type & Mezzanine Floor (Semi / B-Double)',
                    })}
                    description={t('jobs.trailerEquipmentSubtitle', {
                      defaultValue:
                        'Specify physical trailer requirements so only matching carriers can bid.',
                    })}
                    badge={
                      requiredTrailerBodyType || requiresMezzanineFloor
                        ? t('jobs.configuredBadge', { defaultValue: 'Configured' })
                        : t('optional', { defaultValue: 'Optional' })
                    }
                    defaultOpen={Boolean(requiredTrailerBodyType || requiresMezzanineFloor)}
                  >
                    <div className="space-y-3">
                      <Select
                        label={t('jobs.requiredTrailerBodyLabel', {
                          defaultValue: 'Trailer Body Type',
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
                          {t('jobs.requiredTrailerBodyAny', {
                            defaultValue: 'Any / Standard trailer',
                          })}
                        </option>
                        {SENDER_TRAILER_BODY_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.label}
                          </option>
                        ))}
                      </Select>
                      {requiredTrailerBodyType ? (
                        <p className="text-[11px] text-clox-mute">
                          {
                            SENDER_TRAILER_BODY_OPTIONS.find(
                              (o) => o.code === requiredTrailerBodyType,
                            )?.description
                          }
                        </p>
                      ) : null}
                      <ChoiceCheck
                        checked={requiresMezzanineFloor}
                        onChange={(e) =>
                          form.setValue('requiresMezzanineFloor', e.target.checked, {
                            shouldDirty: true,
                          })
                        }
                      >
                        <span className="font-medium text-clox-ink">
                          {t('jobs.requiresMezzanineLabel', {
                            defaultValue: 'Mezzanine Floor (Mezz Decks) add-on',
                          })}
                        </span>
                        <span className="block text-[11px] text-clox-mute">
                          {t('jobs.requiresMezzanineHint', {
                            defaultValue:
                              'Internal second steel deck for non-crushable double-stacking under Australia’s 4.3 m height limit. Adds the platform mezzanine loading to the minimum rate floor.',
                          })}
                        </span>
                      </ChoiceCheck>
                      {cap ? (
                        <div className="rounded-clox-sm border border-clox-border bg-clox-surface-alt px-3 py-2 text-xs">
                          <p className="font-semibold text-clox-ink">{cap.summaryLine}</p>
                          <p className="mt-0.5 text-[11px] text-clox-mute">{cap.disclaimer}</p>
                        </div>
                      ) : null}
                    </div>
                  </CollapsibleSection>
                );
              })()}
            </div>
          </>
        ) : null}

        {step === 'confirm' ? (
          <>
            {/* Receiver details */}
            <div className="mb-6">
              <h3 className="mb-3 font-display text-sm font-semibold text-clox-ink">
                {t('jobs.receiverSectionTitle', { defaultValue: 'Receiver Details' })}
              </h3>
              <Field
                label={t('jobs.receiverNameLabel')}
                placeholder={t('jobs.placeholderReceiverName')}
                required
                autoComplete="name"
                error={form.formState.errors.receiverName?.message}
                {...form.register('receiverName')}
              />
              <Field
                type="email"
                label={t('jobs.receiverEmailLabel')}
                placeholder={t('jobs.placeholderReceiverEmail')}
                required
                autoComplete="email"
                error={form.formState.errors.receiverEmail?.message}
                {...form.register('receiverEmail')}
              />
              <Field
                type="tel"
                label={t('jobs.receiverPhone', { defaultValue: 'Receiver Phone' })}
                placeholder={t('jobs.placeholderReceiverPhone', { defaultValue: '+61 400 000 000' })}
                required
                autoComplete="tel"
                error={form.formState.errors.receiverPhone?.message}
                {...form.register('receiverPhone')}
              />
              <CollapsibleSection
                className="mt-3"
                title={t('jobs.receiverAltContactTitle', {
                  defaultValue: 'Alternate receiver contact',
                })}
                description={t('jobs.receiverAltContactHint', {
                  defaultValue: 'Backup email or phone for delivery notifications and POD.',
                })}
                badge={t('optional', { defaultValue: 'Optional' })}
                defaultOpen={Boolean(
                  form.getValues('receiverAltEmail') || form.getValues('receiverAltPhone'),
                )}
                hasError={Boolean(
                  form.formState.errors.receiverAltEmail ||
                    form.formState.errors.receiverAltPhone,
                )}
              >
                <div className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-2">
                  <Field
                    type="email"
                    label={t('jobs.receiverAltEmail', {
                      defaultValue: 'Alternate Email (optional)',
                    })}
                    placeholder={t('jobs.placeholderReceiverAltEmail', {
                      defaultValue: 'secondary@example.com',
                    })}
                    error={form.formState.errors.receiverAltEmail?.message}
                    {...form.register('receiverAltEmail')}
                  />
                  <Field
                    type="tel"
                    label={t('jobs.receiverAltPhone', {
                      defaultValue: 'Alternate Phone (optional)',
                    })}
                    placeholder={t('jobs.placeholderReceiverAltPhone', {
                      defaultValue: '+61 3 9000 0000',
                    })}
                    error={form.formState.errors.receiverAltPhone?.message}
                    {...form.register('receiverAltPhone')}
                  />
                </div>
              </CollapsibleSection>

              {pricingModel === 'HOURLY' && extraDropoffsArray.fields.length > 0 ? (
                <div className="mt-4 space-y-3">
                  <p className="text-xs text-clox-mute">
                    {t('jobs.extraDropReceiversHint', {
                      defaultValue:
                        'Optional contacts for extra drop-offs (defaults to the primary receiver above).',
                    })}
                  </p>
                  {extraDropoffsArray.fields.map((field, index) => {
                    const stopLabel =
                      extraDropoffs?.[index]?.suburb?.trim() ||
                      t('jobs.additionalDropoffTitle', {
                        defaultValue: `Dropoff Location #${index + 2}`,
                        num: index + 2,
                      });
                    return (
                      <div
                        key={field.id}
                        className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-3"
                      >
                        <p className="mb-2 text-xs font-semibold text-clox-ink">{stopLabel}</p>
                        <div className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-2">
                          <Field
                            label={t('jobs.dropoff2ReceiverNameLabel', {
                              defaultValue: 'Stop receiver name (optional)',
                            })}
                            placeholder={t('jobs.placeholderReceiverName')}
                            error={
                              form.formState.errors.extraDropoffs?.[index]?.receiverName?.message
                            }
                            {...form.register(`extraDropoffs.${index}.receiverName` as const)}
                          />
                          <Field
                            type="email"
                            label={t('jobs.dropoff2ReceiverEmailLabel', {
                              defaultValue: 'Stop receiver email (optional)',
                            })}
                            placeholder={t('jobs.placeholderReceiverEmail')}
                            error={
                              form.formState.errors.extraDropoffs?.[index]?.receiverEmail?.message
                            }
                            {...form.register(`extraDropoffs.${index}.receiverEmail` as const)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* Top Card: Vehicle Class + Transit Time + Free Loading Time Included */}
            <div className="clox-card mb-4 overflow-hidden">
              <div className="flex items-center justify-between p-4 sm:p-5">
                <div className="flex items-center gap-3 sm:gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-clox-surface-alt border border-clox-border text-clox-orange">
                    <Truck className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-clox-ink sm:text-lg">
                      {vehicleTitle}
                    </h3>
                    <button
                      type="button"
                      aria-expanded={showAddressDetails}
                      onClick={() => setShowAddressDetails((prev) => !prev)}
                      className="mt-0.5 inline-flex items-center gap-1 rounded-xs text-xs font-semibold text-clox-orange hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clox-orange"
                    >
                      <span>
                        {showAddressDetails
                          ? t('jobs.hideAddressDetails', { defaultValue: 'Hide Address Details' })
                          : t('jobs.viewAddressDetails', { defaultValue: 'View Address Details' })}
                      </span>
                      <ChevronRight
                        className={cn(
                          'h-3.5 w-3.5 transition-transform duration-200',
                          showAddressDetails && 'rotate-90',
                        )}
                      />
                    </button>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center rounded-xl border border-clox-border bg-clox-surface-alt px-3 py-1.5 text-center sm:px-4 sm:py-2">
                  <span className="font-display text-lg font-bold text-clox-ink sm:text-xl leading-none">
                    {transitMinutes}
                  </span>
                  <span className="mt-0.5 text-[10px] font-semibold text-clox-mute uppercase tracking-wider">
                    mins
                  </span>
                </div>
              </div>

              {/* Collapsible Stop Address Details */}
              {showAddressDetails ? (
                <div className="border-t border-clox-border-soft bg-clox-surface-alt/60 p-4 text-xs space-y-2">
                  <div className="flex items-start gap-2">
                    <span className="inline-block w-16 font-semibold text-clox-mute">
                      {t('jobs.pickupLabel', { defaultValue: 'Pickup' })}:
                    </span>
                    <span className="text-clox-ink font-medium">
                      {pickupAddressLine}, {pickupSuburb} {pickupState} {pickupPostcode}
                    </span>
                  </div>
                  {pricingModel === 'HOURLY' &&
                    (extraPickups ?? []).map((p, idx) =>
                      p.suburb ? (
                        <div key={`extra-p-${idx}`} className="flex items-start gap-2 pl-4">
                          <span className="inline-block w-16 font-semibold text-clox-faint">
                            Stop #{idx + 2}:
                          </span>
                          <span className="text-clox-ink">
                            {p.addressLine}, {p.suburb} {p.state} {p.postcode}
                          </span>
                        </div>
                      ) : null,
                    )}
                  <div className="flex items-start gap-2">
                    <span className="inline-block w-16 font-semibold text-clox-mute">
                      {t('jobs.dropoffLabel', { defaultValue: 'Dropoff' })}:
                    </span>
                    <span className="text-clox-ink font-medium">
                      {dropoffAddressLine}, {dropoffSuburb} {dropoffState} {dropoffPostcode}
                    </span>
                  </div>
                  {pricingModel === 'HOURLY' &&
                    (extraDropoffs ?? []).map((d, idx) =>
                      d.suburb ? (
                        <div key={`extra-d-${idx}`} className="flex items-start gap-2 pl-4">
                          <span className="inline-block w-16 font-semibold text-clox-faint">
                            Drop #{idx + 2}:
                          </span>
                          <span className="text-clox-ink">
                            {d.addressLine}, {d.suburb} {d.state} {d.postcode}
                          </span>
                        </div>
                      ) : null,
                    )}
                </div>
              ) : null}

              {/* Free Loading/Unloading Time Banner */}
              <div className="flex items-center gap-2 border-t border-clox-border-soft bg-clox-surface-alt px-4 py-2.5 text-xs text-clox-ink">
                <Clock className="h-4 w-4 shrink-0 text-clox-orange" />
                <span className="font-medium text-clox-ink">
                  {t('jobs.freeTimeIntro', { defaultValue: 'Free time included:' })}{' '}
                  <strong className="font-bold text-clox-ink">
                    {t('jobs.freeTimePickup', {
                      minutes: freeWaitPickupMinutes,
                      defaultValue: '{{minutes}} mins at pickup',
                    })}
                  </strong>{' '}
                  {t('jobs.freeTimeAnd', { defaultValue: '·' })}{' '}
                  <strong className="font-bold text-clox-ink">
                    {t('jobs.freeTimeDropoff', {
                      minutes: freeWaitDropMinutes,
                      defaultValue: '{{minutes}} mins at dropoff',
                    })}
                  </strong>
                  {'. '}
                  {t('jobs.freeTimeOverage', {
                    defaultValue:
                      'Waiting beyond this is charged to you as a surcharge (you approve it before the driver continues).',
                  })}
                </span>
              </div>
            </div>

            {/* Middle Card: Tax Invoice / ABN Status Card (needs an account — hidden for guests) */}
            {guest ? null : (
            <div className="clox-card mb-4 overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 sm:p-5">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${
                      hasAbn
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-400'
                        : 'border-clox-border bg-clox-surface-alt text-clox-mute'
                    }`}
                  >
                    {hasAbn ? (
                      <CheckCircle2 className="h-6 w-6" />
                    ) : (
                      <FileText className="h-6 w-6" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold text-clox-ink truncate sm:text-lg">
                      {hasAbn
                        ? `${t('jobs.taxInvoicePrefix', { defaultValue: 'Tax Invoice' })}: ${
                            company?.invoiceLegalName || company?.legalName
                          }`
                        : t('jobs.noAbnRegistered', { defaultValue: 'No ABN Registered' })}
                    </h3>
                    <p className="mt-0.5 text-xs text-clox-mute truncate">
                      {hasAbn
                        ? `ABN: ${formattedCompanyAbn}`
                        : t('jobs.noAbnNotice', {
                            defaultValue:
                              'Invoices will be issued without an ABN. Add your ABN to claim 10% GST credits.',
                          })}
                    </p>
                  </div>
                </div>

                <div className="flex items-center shrink-0">
                  <Link
                    to="/account"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-clox-border bg-clox-surface px-3 py-1.5 text-xs font-semibold text-clox-ink shadow-sm transition hover:bg-clox-surface-alt hover:text-clox-orange focus:outline-none focus:ring-2 focus:ring-clox-orange"
                  >
                    <span>
                      {hasAbn
                        ? t('jobs.manageAbnInAccount', { defaultValue: 'Manage in Account' })
                        : t('jobs.addAbnInAccount', { defaultValue: 'Add ABN' })}
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 text-clox-mute" />
                  </Link>
                </div>
              </div>

              {/* Bottom subtext banner */}
              <div className="border-t border-clox-border-soft bg-clox-surface-alt px-4 py-2.5 text-xs">
                {hasAbn ? (
                  <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {t('jobs.abnVerifiedTaxInvoiceNotice', {
                      defaultValue:
                        'Compliant 10% GST Tax Invoice will be issued to claim Input Tax Credit',
                    })}
                  </span>
                ) : (
                  <span className="text-clox-mute">
                    {t('jobs.getInvoicesWithAbnNoticePrefix', {
                      defaultValue: 'Update your ABN in Account settings to claim',
                    })}{' '}
                    <strong className="font-bold text-clox-ink">
                      {t('jobs.getInvoicesWithAbnNoticeBold', {
                        defaultValue: '10% GST Input Tax Credit',
                      })}
                    </strong>
                  </span>
                )}
              </div>
            </div>
            )}

            <div className="mb-4 rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
              <p className="font-display text-sm font-semibold text-clox-ink">
                {t('jobs.wizard.summaryTitle')}
              </p>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-clox-mute">{t('jobs.wizard.summaryPricing')}</dt>
                  <dd className="text-right font-medium text-clox-ink">
                    {pricingModel === 'HOURLY'
                      ? `${t('jobs.pricingHourly')} · ${
                          routeEstimate?.billableHours != null
                            ? `${routeEstimate.billableHours} billable hrs (~${routeEstimate.distanceKm} km)`
                            : 'Min 4 billable hrs'
                        }`
                      : `${t('jobs.pricingPerKm')} · ${t('jobs.wizard.summaryDistance', {
                          km: Number.isFinite(distanceKm) ? distanceKm : '—',
                        })}`}
                    {pricingModel === 'HOURLY' ? (
                      <span className="mt-0.5 block text-xs font-normal text-clox-faint">
                        {t('jobs.hourlyMinSummaryLine', {
                          defaultValue: `Minimum hourly base charge: $${(
                            (routeEstimate?.minChargeIncGstCents ??
                              Math.max(
                                routeEstimate?.minBaseCents ?? 20_000,
                                (routeEstimate?.minBillableHours ?? 4) *
                                  (routeEstimate?.hourlyRateCents ?? 8_000),
                              )) / 100
                          ).toFixed(2)} inc GST (${routeEstimate?.minBillableHours ?? 4} hrs @ $${(
                            (routeEstimate?.hourlyRateCents ?? 8_000) / 100
                          ).toFixed(2)}/hr)${
                            routeEstimate?.estimateIncGstCents != null
                              ? ` · Est. ${formatDollars(routeEstimate.estimateIncGstCents)} inc GST`
                              : ''
                          }`,
                        })}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-clox-mute">
                    {t('jobs.pickupAtLabel', { defaultValue: 'Pickup date & time' })}
                  </dt>
                  <dd className="text-right font-medium text-clox-ink">
                    {formatPickupWhen(
                      (() => {
                        try {
                          return fromDatetimeLocalValue(pickupAt, pickupState);
                        } catch {
                          return null;
                        }
                      })(),
                      pickupState,
                    ) ?? t('dash')}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-clox-mute">
                    {t('jobs.view.sectionStops', { defaultValue: 'Route Stops' })}
                  </dt>
                  <dd className="text-right font-medium text-clox-ink">
                    {pickupAddressLine}, {pickupSuburb} {pickupState} {pickupPostcode}
                    {pricingModel === 'HOURLY' &&
                      (extraPickups ?? []).map((p, idx) =>
                        p.suburb ? (
                          <span
                            key={`sum-p-${idx}`}
                            className="mt-0.5 block text-xs font-normal text-clox-faint"
                          >
                            + Pickup #{idx + 2}: {p.addressLine}, {p.suburb} {p.state} {p.postcode}
                          </span>
                        ) : null,
                      )}
                    <span className="mt-0.5 block text-xs font-normal text-clox-faint">
                      → {dropoffAddressLine}, {dropoffSuburb} {dropoffState} {dropoffPostcode}
                    </span>
                    {pricingModel === 'HOURLY' &&
                      (extraDropoffs ?? []).map((d, idx) =>
                        d.suburb ? (
                          <span
                            key={`sum-d-${idx}`}
                            className="mt-0.5 block text-xs font-normal text-clox-faint"
                          >
                            → Dropoff #{idx + 2}: {d.addressLine}, {d.suburb} {d.state} {d.postcode}
                          </span>
                        ) : null,
                      )}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-clox-mute">{t('jobs.wizard.summaryCargo')}</dt>
                  <dd className="text-right font-medium text-clox-ink">
                    {deadWeightKg} kg ·{' '}
                    {t('jobs.wizard.summaryDims', {
                      l: lengthCm,
                      w: widthCm,
                      h: heightCm,
                    })}
                    <span className="mt-0.5 block text-xs font-normal text-clox-faint">
                      {loadTypes.join(', ')}
                      {loadTypeSubtypes.length > 0
                        ? ` · ${loadTypeSubtypes.map((c) => c.split(':')[1] ?? c).join(', ')}`
                        : ''}
                      {minVehicleClass || recommend.data?.recommendedVehicleClass
                        ? ` · Class: ${minVehicleClass || recommend.data?.recommendedVehicleClass}`
                        : ''}
                      {recommend.data
                        ? ` · Chargeable: ${recommend.data.chargeableWeightKg.toFixed(1)} kg`
                        : ''}
                    </span>
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-clox-mute">{t('jobs.wizard.summaryReceiver')}</dt>
                  <dd className="text-right font-medium text-clox-ink">
                    {receiverName || '—'}
                    <span className="mt-0.5 block text-xs font-normal text-clox-faint">
                      {[receiverEmail, receiverPhone].filter(Boolean).join(' · ') || '—'}
                    </span>
                    {receiverAltEmail || receiverAltPhone ? (
                      <span className="mt-0.5 block text-xs font-normal text-clox-faint">
                        Alt: {[receiverAltEmail, receiverAltPhone].filter(Boolean).join(' · ')}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-clox-mute">{t('jobs.siteAccess.badge')}</dt>
                  <dd className="text-right font-medium text-clox-ink">
                    {formatManeuverabilityLabel(form.watch('siteManeuverability'))} ·{' '}
                    {formatFacilityLabel(form.watch('siteFacility'))}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Site Access Disclaimer */}
            <div className="mb-6 rounded-clox-md border border-amber-500/30 bg-amber-500/5 p-3.5">
              <ChoiceCheck
                error={form.formState.errors.siteDisclaimerAccepted?.message}
                {...form.register('siteDisclaimerAccepted')}
              >
                <span className="text-xs font-medium text-clox-ink">
                  {t('jobs.siteDisclaimer')}
                </span>
              </ChoiceCheck>
            </div>

            {/* What happens next */}
            <Notice
              tone="info"
              className="mb-4"
              title={t('jobs.journeyAfterDraftTitle', { defaultValue: 'What happens next?' })}
            >
              <p className="text-xs">
                {guest
                  ? t('jobs.journeyGuest', {
                      defaultValue:
                        'Register & verify your email → CLOX approves your account → Publish → Carriers bid → You accept & pay → Track delivery. Your job is kept safe in this browser until then.',
                    })
                  : t('jobs.journeyAfterDraft', {
                      defaultValue:
                        'Save draft → Publish → Carriers bid → You accept & pay → Track delivery.',
                    })}
              </p>
            </Notice>
          </>
        ) : null}

        {save.isError ? (
          <Notice tone="error" className="mb-4">
            {getErrorDetail(save.error)}
          </Notice>
        ) : null}

        <div
          className="sticky bottom-0 z-20 -mx-2 mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-clox-border bg-clox-bg/95 px-2 py-3 backdrop-blur supports-[backdrop-filter]:bg-clox-bg/85"
          role="region"
          aria-label={t('jobs.wizard.actionsAria', { defaultValue: 'Form actions' })}
        >
          <div className="flex flex-wrap items-center gap-2">
            {stepIndex > 0 ? (
              <Button
                type="button"
                variant="secondary"
                disabled={isAdvancing || save.isPending}
                onClick={goBack}
              >
                {t('jobs.wizard.back')}
              </Button>
            ) : null}
            {guest ? null : (
              <Button
                type="button"
                variant="ghost"
                disabled={save.isPending}
                onClick={() => void handleCancel()}
              >
                {t('jobs.wizard.cancel')}
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {step !== 'confirm' ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={save.isPending || isAdvancing}
                  onClick={handleSaveLocalDraft}
                  className="gap-1.5"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden />
                  <span>{t('jobs.saveDraft', { defaultValue: 'Save draft' })}</span>
                </Button>
                <Button
                  type="button"
                  variant="cta"
                  disabled={isAdvancing || save.isPending}
                  onClick={() => void goNext()}
                  className="gap-1.5"
                >
                  {isAdvancing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      <span>{t('jobs.wizard.checking', { defaultValue: 'Checking…' })}</span>
                    </>
                  ) : (
                    t('jobs.wizard.next')
                  )}
                </Button>
              </>
            ) : (
              <Button
                type="submit"
                variant="cta"
                disabled={save.isPending || dgUploading}
                className="gap-1.5"
              >
                {save.isPending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    <span>{t('saving')}</span>
                  </>
                ) : guest ? (
                  t('jobs.guestPublish', { defaultValue: 'Register & publish' })
                ) : isClaimingGuestDraft ? (
                  t('jobs.guestClaimPublish', { defaultValue: 'Save & request publish' })
                ) : isEdit ? (
                  t('jobs.saveDraft')
                ) : (
                  t('jobs.createDraft')
                )}
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

export function JobDetailPage() {
  const { t } = useTranslation('common');
  const { id = '' } = useParams();
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [previewingProposalId, setPreviewingProposalId] = useState<string | null>(null);
  const job = useQuery({
    queryKey: ['jobs', id],
    queryFn: () => getSenderJob(id),
    enabled: role === AppRole.SENDER && Boolean(id),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 10_000,
  });
  const detailFloorInput = useMemo(() => {
    const j = job.data;
    if (!j) return null;
    const pricingModel =
      j.pricingModel === 'HOURLY' || j.pricingModel === 'PER_KM' ? j.pricingModel : null;
    const vehicleClassCode =
      (j.pricingVehicleClass || j.minVehicleClass || '').trim() || null;
    if (!pricingModel || !vehicleClassCode) return null;
    const pickupState =
      j.stops.find((s) => s.stopType === 'PICKUP')?.state ?? j.stops[0]?.state ?? null;
    return {
      vehicleClassCode,
      pricingModel: pricingModel as 'PER_KM' | 'HOURLY',
      distanceKm: j.route.distanceKm,
      billableHours: j.route.billableHours,
      at: j.pickupAt ?? null,
      pickupState: pickupState?.trim() ? pickupState.trim().toUpperCase() : null,
      requiresDg: j.requiresDg,
      requiresReefer: Boolean(j.requiresReefer),
      requiresMezzanineFloor: Boolean(j.requiresMezzanineFloor),
      bodyCode: j.requiresReefer
        ? ('REEFER' as const)
        : j.requiresDg
          ? ('DG' as const)
          : j.requiresMezzanineFloor
            ? ('MEZZANINE' as const)
            : ('DRY' as const),
      backhaul: Boolean(j.isBackhaul),
    };
  }, [job.data]);
  const detailFloorPreview = useRateFloorPreview(detailFloorInput, {
    enabled: role === AppRole.SENDER && Boolean(detailFloorInput) && job.data?.status === 'DRAFT',
  });
  const [acceptMsg, setAcceptMsg] = useState<string | null>(null);
  const [scaChallenge, setScaChallenge] = useState<{
    clientSecret: string;
    customerSessionClientSecret?: string | null;
    publishableKey: string;
    stripeStatus?: string;
    amountIncGstCents?: number;
  } | null>(null);

  const toast = useToast();
  const navigate = useNavigate();

  const publish = useMutation({
    mutationFn: () => requestPublishJob(id),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['jobs', id] });
      void qc.invalidateQueries({ queryKey: ['jobs'] });
      if (res.status === 'BLOCKED') {
        toast.info(
          t('jobs.publishBlockedToast', {
            defaultValue:
              'Draft saved for publish — finish verification so Ops can review. Carriers will not see this job yet.',
          }),
        );
        if (res.href) navigate(res.href);
        return;
      }
      toast.success(
        t('jobs.publishLiveToast', {
          defaultValue: 'Job published — open for carrier bids.',
        }),
      );
    },
    onError: (err) => {
      const body = isAxiosError(err)
        ? (err.response?.data as {
            code?: string;
            href?: string;
            message?: string | { code?: string; floorIncGstCents?: number };
            floorIncGstCents?: number;
            floorExGstCents?: number;
          })
        : null;
      const nested =
        body?.message && typeof body.message === 'object' ? body.message : null;
      const code =
        body?.code ||
        nested?.code ||
        (err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code ?? '')
          : '');
      if (code === 'PRICE_BELOW_FLOOR') {
        const floorInc = body?.floorIncGstCents ?? nested?.floorIncGstCents;
        toast.error(
          floorInc != null
            ? t('jobs.floorPublishRejected', {
                defaultValue:
                  'Cannot publish below the minimum price. Current floor is {{inc}} inc GST — edit the job or try again after rates update.',
                inc: formatDollars(floorInc),
              })
            : getErrorDetail(err),
        );
        void qc.invalidateQueries({ queryKey: ['jobs', id] });
        return;
      }
      toast.error(getErrorDetail(err));
      const data =
        err && typeof err === 'object' && 'data' in err
          ? (err as { data?: { href?: string } }).data
          : undefined;
      if (code === 'SENDER_NOT_BOOKING_READY') {
        navigate(
          body?.href ??
            data?.href ??
            `/sender/onboarding?returnTo=${encodeURIComponent(`/jobs/${id}`)}`,
        );
      }
    },
  });

  const applyAcceptResult = async (res: AcceptProposalResult) => {
    if (res.paidAndConfirmed) {
      setScaChallenge(null);
      setAcceptMsg(
        `${res.mock ? t('jobs.paidAndLockedMock') : t('jobs.paidAndLocked')}${res.idempotentReplay ? ` · ${t('jobs.idempotentReplay')}` : ''}`,
      );
    } else if (res.clientSecret && res.publishableKey) {
      // Always open pay sheet on accept (saved/default card or new card) — never silent lock.
      setAcceptMsg(
        res.stripeStatus === 'requires_action'
          ? t('jobs.scaRequired')
          : t('jobs.paymentMethodRequired', {
              defaultValue: 'Complete card payment to lock this assignment.',
            }),
      );
      setScaChallenge({
        clientSecret: res.clientSecret,
        customerSessionClientSecret: res.customerSessionClientSecret ?? null,
        publishableKey: res.publishableKey,
        stripeStatus: res.stripeStatus,
        amountIncGstCents: res.amountIncGstCents,
      });
    } else if (res.clientSecret && !res.publishableKey) {
      setScaChallenge(null);
      setAcceptMsg(t('jobs.scaMissingPublishable'));
    } else {
      setScaChallenge(null);
      const status = String(res.paymentStatus ?? res.stripeStatus ?? '').toUpperCase();
      if (status.includes('FAIL') || status.includes('CANCEL')) {
        setAcceptMsg(t('jobs.acceptPaymentFailed'));
      } else if (status.includes('PEND') || status.includes('PROCESS') || status.includes('REQUIRES')) {
        setAcceptMsg(t('jobs.acceptPaymentPending'));
      } else if (res.message?.trim()) {
        setAcceptMsg(res.message.trim());
      } else {
        setAcceptMsg(t('jobs.acceptPaymentPending'));
      }
    }
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['jobs', id] }),
      qc.invalidateQueries({ queryKey: ['jobs'] }),
      qc.invalidateQueries({ queryKey: ['carrier', 'vehicles'] }),
      qc.invalidateQueries({ queryKey: ['carrier', 'drivers'] }),
      qc.invalidateQueries({ queryKey: ['matching', 'board'] }),
    ]);
  };

  const approveReplacement = useMutation({
    mutationFn: (exceptionId: string) => approveTripExceptionReplacement(exceptionId),
    onSuccess: async () => {
      toast.success(t('jobs.exceptionApproveSuccess'));
      await qc.invalidateQueries({ queryKey: ['jobs', id] });
    },
  });

  const rejectReplacement = useMutation({
    mutationFn: (exceptionId: string) => rejectTripExceptionReplacement(exceptionId),
    onSuccess: async () => {
      toast.success(t('jobs.exceptionRejectSuccess'));
      await qc.invalidateQueries({ queryKey: ['jobs', id] });
    },
  });

  const accept = useMutation({
    mutationFn: (proposalId: string) => acceptProposal(id, proposalId),
    onError: (err) => {
      setScaChallenge(null);
      setAcceptMsg(getErrorDetail(err));
    },
    onSuccess: (res) => {
      void applyAcceptResult(res);
    },
  });

  const resumePayment = useMutation({
    mutationFn: () => syncJobPayment(id),
    onError: (err) => {
      setScaChallenge(null);
      setAcceptMsg(getErrorDetail(err));
    },
    onSuccess: (res) => {
      void applyAcceptResult(res);
    },
  });

  const cancel = useMutation({
    mutationFn: () => cancelJob(id),
    onSuccess: () => {
      toast.success(
        t('jobs.cancelSuccess', {
          defaultValue: 'Job cancelled successfully. Any open bids have been closed.',
        }),
      );
      void qc.invalidateQueries({ queryKey: ['jobs', id] });
      void qc.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => {
      toast.error(getErrorDetail(err));
    },
  });

  const [proposalSort, setProposalSort] = useState<'recommended' | 'price' | 'reliability'>('recommended');
  const [editInductionOpen, setEditInductionOpen] = useState(false);
  const [editInductionUrl, setEditInductionUrl] = useState('');
  const [editInductionNotes, setEditInductionNotes] = useState('');

  const shortlistMutation = useMutation({
    mutationFn: (proposalId: string) => shortlistProposal(id, proposalId),
    onSuccess: async () => {
      toast.success(
        t('jobs.induction.shortlistedSuccess', {
          defaultValue: 'Carrier shortlisted and site induction link shared.',
        }),
      );
      await qc.invalidateQueries({ queryKey: ['jobs', id] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const updateInductionMutation = useMutation({
    mutationFn: () => {
      const trimmedUrl = editInductionUrl.trim();
      if (trimmedUrl) {
        try {
          if (new URL(trimmedUrl).protocol !== 'https:') {
            throw new Error(
              t('jobs.induction.invalidUrl', {
                defaultValue: 'Enter a valid https:// induction link.',
              }),
            );
          }
        } catch {
          throw new Error(
            t('jobs.induction.invalidUrl', {
              defaultValue: 'Enter a valid https:// induction link.',
            }),
          );
        }
      }
      return updateJobSiteInduction(id, {
        siteInductionUrl: trimmedUrl || null,
        siteInductionNotes: editInductionNotes.trim() || null,
      });
    },
    onSuccess: async () => {
      setEditInductionOpen(false);
      toast.success(
        t('jobs.induction.updatedAfterAwardSuccess', {
          defaultValue: 'Site induction updated. Assigned driver and carrier have been notified.',
        }),
      );
      await qc.invalidateQueries({ queryKey: ['jobs', id] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });
  const jobProposals = job.data?.proposals;
  const hasSiteInduction = Boolean(
    job.data?.siteInductionUrl && job.data?.siteInductionMode === 'SHORTLIST_FIRST',
  );
  const sortedProposals = useMemo(() => {
    const list = [...(jobProposals ?? [])];
    if (proposalSort === 'price') {
      return list.sort((a, b) => a.amountIncGstCents - b.amountIncGstCents);
    }
    if (proposalSort === 'reliability') {
      return list.sort(
        (a, b) =>
          (b.reliabilityScore ?? b.carrierCompany?.reliabilityScore ?? 100) -
          (a.reliabilityScore ?? a.carrierCompany?.reliabilityScore ?? 100),
      );
    }
    return list.sort((a, b) => {
      if (a.status === 'SUBMITTED' && b.status !== 'SUBMITTED') return -1;
      if (a.status !== 'SUBMITTED' && b.status === 'SUBMITTED') return 1;
      // Recommend site-inducted drivers first when the job has a site induction link (non-inducted still shown)
      if (hasSiteInduction && Boolean(a.driverInducted) !== Boolean(b.driverInducted)) {
        return a.driverInducted ? -1 : 1;
      }
      const aRel = a.reliabilityScore ?? a.carrierCompany?.reliabilityScore ?? 100;
      const bRel = b.reliabilityScore ?? b.carrierCompany?.reliabilityScore ?? 100;
      if (Math.abs(aRel - bRel) >= 10) return bRel - aRel;
      return a.amountIncGstCents - b.amountIncGstCents;
    });
  }, [jobProposals, proposalSort, hasSiteInduction]);

  if (role !== AppRole.SENDER) return <Navigate to="/" replace />;
  if (job.isLoading) return <LoadingBlock label={t('jobs.loadingDetail')} />;
  if (job.isError || !job.data) {
    return (
      <Notice tone="error">{getErrorDetail(job.error)}</Notice>
    );
  }

  const j = job.data;
  const openProposals = (j.proposals ?? []).filter((p) => p.status === 'SUBMITTED');
  const pricingLabel =
    j.pricingModel === 'HOURLY' ? t('jobs.pricingHourly') : t('jobs.pricingPerKm');
  const canEdit = Boolean(j.editability?.mode && j.editability.mode !== 'NONE');
  const showPublish = j.status === 'DRAFT';
  const waitingVerification = j.status === 'DRAFT' && Boolean(j.publishRequestedAt);
  const liveFloorInc =
    detailFloorPreview.data?.floorIncGstCents ?? j.rateFloor?.incGstCents ?? null;
  const publishBlockedByFloor =
    showPublish &&
    liveFloorInc != null &&
    liveFloorInc > 0 &&
    j.estimate.incGstCents != null &&
    j.estimate.incGstCents < liveFloorInc;

  const publishJobAction = () => {
    if (publishBlockedByFloor) {
      toast.error(
        t('jobs.floorPublishRejected', {
          defaultValue:
            'Cannot publish below the minimum price. Current floor is {{inc}} inc GST — edit the job or try again after rates update.',
          inc: formatDollars(liveFloorInc ?? 0),
        }),
      );
      return;
    }
    void (async () => {
      const ok = await confirm({
        title: t('confirm.publishJobTitle'),
        description: waitingVerification
          ? t('confirm.publishJobBodyWaiting', {
              defaultValue:
                'If verification is still pending, we will keep this draft private and send you to onboarding. Carriers only see the job after Ops approves you and publish succeeds.',
            })
          : t('confirm.publishJobBody'),
        confirmLabel: t('jobs.publish'),
      });
      if (ok) publish.mutate();
    })();
  };

  const canCancel =
    Boolean(j) &&
    j.status !== 'CANCELLED' &&
    j.status !== 'COMPLETED' &&
    (!j.assignment || j.assignment.status === 'CANCELLED');

  const cancelJobAction = () => {
    void (async () => {
      const ok = await confirm({
        title: t('confirm.cancelJobTitle', { defaultValue: 'Cancel Job' }),
        description: t('confirm.cancelJobBody', {
          defaultValue:
            'Are you sure you want to cancel this job? All pending carrier proposals will be closed and vehicles/drivers will be released.',
        }),
        confirmLabel: t('jobs.cancelJob', { defaultValue: 'Cancel Job' }),
      });
      if (ok) cancel.mutate();
    })();
  };

  const detailRow = (label: string, value: ReactNode) => (
    <div className="flex flex-wrap justify-between gap-2 text-sm">
      <dt className="text-clox-mute">{label}</dt>
      <dd className="text-right font-medium text-clox-ink">{value}</dd>
    </div>
  );

  return (
    <div>
      <Link to="/jobs" className="text-sm text-clox-orange hover:underline">
        ← {t('jobs.backToJobs')}
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-clox-ink">
            {j.title ?? t('jobs.fallbackTitle')}
          </h1>
          <p className="mt-1 text-sm text-clox-mute">
            {pricingLabel}
            {j.minVehicleClass
              ? ` · ${t('jobs.view.minClass')} ${j.minVehicleClass}`
              : ''}
            {j.recommendedVehicleClass
              ? ` · ${t('jobs.view.recClass')} ${j.recommendedVehicleClass}`
              : ''}
          </p>
          <p className="mt-1 font-mono text-[11px] text-clox-faint">
            {t('jobs.view.jobId')} · {j.id.slice(0, 8)}
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-clox-faint">
            {formatPickupWhen(
              j.pickupAt,
              j.stops?.find((s) => s.stopType === 'PICKUP')?.state,
            ) ? (
              <p>
                {t('jobs.pickupAtLine', {
                  when: formatPickupWhen(
                    j.pickupAt,
                    j.stops?.find((s) => s.stopType === 'PICKUP')?.state,
                  ),
                })}
              </p>
            ) : null}
            {formatWhen(j.createdAt) ? (
              <p>{t('jobs.createdAt', { when: formatWhen(j.createdAt) })}</p>
            ) : null}
            {formatWhen(j.publishedAt) ? (
              <p>{t('jobs.publishedAt', { when: formatWhen(j.publishedAt) })}</p>
            ) : null}
            {formatWhen(j.completedAt) ? (
              <p>{t('jobs.completedAt', { when: formatWhen(j.completedAt) })}</p>
            ) : null}
          </div>
        </div>
        {(() => {
          const lifecycle = resolveSenderJobLifecycleDisplay(j);
          return (
            <StatusPill tone={lifecycle.tone}>
              {t(lifecycle.labelKey, { defaultValue: lifecycle.defaultLabel })}
            </StatusPill>
          );
        })()}
      </div>

      {j.openException ? (
        <Notice
          tone={
            j.openException.status === 'AWAITING_SENDER_APPROVAL' ? 'info' : 'warn'
          }
          className="mt-4"
          title={
            j.openException.status === 'AWAITING_SENDER_APPROVAL'
              ? t('jobs.exceptionApproveTitle')
              : t('jobs.exceptionBannerTitle')
          }
        >
          <p className="text-sm">
            {j.openException.kind} · {j.openException.phase} · {j.openException.status}
          </p>
          {j.openException.note ? (
            <p className="mt-1 text-xs text-clox-mute">{j.openException.note}</p>
          ) : null}
          {j.openException.status === 'AWAITING_SENDER_APPROVAL' ? (
            <>
              {(j.openException.proposedVehicle || j.openException.proposedDriver) && (
                <p className="mt-2 text-sm font-medium text-clox-ink">
                  {t('jobs.exceptionProposedCrew', {
                    vehicle:
                      j.openException.proposedVehicle?.registration ??
                      j.openException.proposedVehicle?.label ??
                      t('dash'),
                    driver:
                      j.openException.proposedDriver?.name ??
                      j.openException.proposedDriver?.email ??
                      t('dash'),
                  })}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="cta"
                  disabled={approveReplacement.isPending || rejectReplacement.isPending}
                  onClick={() => approveReplacement.mutate(j.openException!.id)}
                >
                  {approveReplacement.isPending
                    ? t('loading')
                    : t('jobs.exceptionApprove')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={approveReplacement.isPending || rejectReplacement.isPending}
                  onClick={async () => {
                    const ok = await confirm({
                      title: t('jobs.exceptionReject'),
                      description: t('jobs.exceptionRejectConfirm'),
                      confirmLabel: t('jobs.exceptionReject'),
                      tone: 'destructive',
                    });
                    if (ok) rejectReplacement.mutate(j.openException!.id);
                  }}
                >
                  {rejectReplacement.isPending
                    ? t('loading')
                    : t('jobs.exceptionReject')}
                </Button>
              </div>
              {approveReplacement.isError ? (
                <Notice tone="error" className="mt-2">
                  {getErrorDetail(approveReplacement.error)}
                </Notice>
              ) : null}
              {rejectReplacement.isError ? (
                <Notice tone="error" className="mt-2">
                  {getErrorDetail(rejectReplacement.error)}
                </Notice>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-xs text-clox-faint">{t('jobs.exceptionBannerHint')}</p>
          )}
        </Notice>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="min-w-0 space-y-4">
          <section className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
            <h2 className="font-display text-sm font-semibold text-clox-ink">
              {t('jobs.view.sectionPricing')}
            </h2>
            <dl className="mt-3 space-y-2">
              {detailRow(t('validation.pricingModelLabel'), pricingLabel)}
              {detailRow(
                t('jobs.view.distance'),
                j.route.distanceKm != null ? `${j.route.distanceKm} km` : t('dash'),
              )}
              {detailRow(
                t('jobs.view.duration'),
                <>
                  {j.route.durationMinutes != null
                    ? `${j.route.durationMinutes} min`
                    : t('dash')}
                  {j.route.fatigueBreakMinutes > 0
                    ? ` ${t('jobs.fatigueBreak', { minutes: j.route.fatigueBreakMinutes })}`
                    : ''}
                  {j.route.billableHours != null
                    ? ` ${t('jobs.billableHours', { hours: j.route.billableHours })}`
                    : ''}
                </>,
              )}
              {detailRow(
                t('jobs.view.estimate'),
                j.estimate.incGstCents != null
                  ? t('jobs.estimateIncGst', {
                      amount: formatDollars(j.estimate.incGstCents),
                    })
                  : t('dash'),
              )}
            </dl>
            <JobRateFloorPanel
              className="mt-3"
              preview={detailFloorPreview.data}
              loading={detailFloorPreview.isFetching && !detailFloorPreview.data}
              errorText={
                detailFloorPreview.isError ? getErrorDetail(detailFloorPreview.error) : null
              }
              fallback={
                j.rateFloor?.incGstCents != null
                  ? {
                      exGstCents: j.rateFloor.exGstCents,
                      incGstCents: j.rateFloor.incGstCents,
                      versionId: j.rateFloor.versionId,
                      breakdown:
                        j.rateFloor.breakdown && typeof j.rateFloor.breakdown === 'object'
                          ? (j.rateFloor.breakdown as Record<string, unknown>)
                          : null,
                    }
                  : null
              }
              estimateIncGstCents={j.estimate.incGstCents}
            />
          </section>

          {(j.stops?.length ?? 0) > 0 ? (
            <section className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
              <h2 className="font-display text-sm font-semibold text-clox-ink">
                {t('jobs.view.sectionStops')}
              </h2>
              <ol className="mt-3 space-y-2">
                {j.stops.map((s) => {
                  const seg = j.loadProfile?.segments?.find(
                    (x) => x.sequence === s.sequence,
                  );
                  return (
                    <li
                      key={s.id ?? `${s.sequence}-${s.stopType}`}
                      className="flex flex-wrap items-baseline justify-between gap-2 text-sm"
                    >
                      <span className="font-medium text-clox-ink">
                        {s.stopType} ·{' '}
                        {[
                          s.addressLine,
                          s.suburb ?? t('dash'),
                          [s.state, s.postcode].filter(Boolean).join(' '),
                        ]
                          .filter(Boolean)
                          .join(', ')}
                        {s.weightKg != null
                          ? ` · ${s.weightKg} kg ${s.stopType === 'PICKUP' ? 'on' : 'off'}`
                          : ''}
                        {seg != null ? ` · onboard ${seg.onboardKgAfter} kg` : ''}
                      </span>
                      {s.receiverName || s.receiverEmail ? (
                        <span className="text-xs text-clox-faint">
                          {[s.receiverName, s.receiverEmail].filter(Boolean).join(' · ')}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
              {j.loadProfile ? (
                <p className="mt-3 text-xs text-clox-mute">
                  {t('jobs.loadProfilePeakHint', {
                    defaultValue: 'Peak onboard {{peak}} kg (vehicle class uses peak, not total freight).',
                    peak: j.loadProfile.peakOnboardKg,
                  })}
                </p>
              ) : null}
            </section>
          ) : null}

          {(j.assignment || j.payment) && (
            <section className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-clox-ink">
                  {t('jobs.view.sectionAssignment')}
                </h2>
                {j.assignment &&
                !j.assignment.paidAndConfirmed &&
                j.assignment.status === 'PENDING' ? (
                  <Button
                    type="button"
                    variant="cta"
                    size="sm"
                    disabled={resumePayment.isPending}
                    onClick={() => resumePayment.mutate()}
                  >
                    {resumePayment.isPending
                      ? t('loading')
                      : t('jobs.completePayment', { defaultValue: 'Complete payment' })}
                  </Button>
                ) : null}
              </div>
              <dl className="mt-3 space-y-2">
                {j.assignment
                  ? detailRow(
                      t('jobs.view.assignmentStatus'),
                      (() => {
                        const asg = resolveSenderAssignmentStatusLabel(j.assignment!);
                        return (
                          <StatusPill tone={asg.tone}>
                            {t(asg.labelKey, { defaultValue: asg.defaultLabel })}
                          </StatusPill>
                        );
                      })(),
                    )
                  : null}
                {j.payment || j.assignment?.paidAndConfirmed
                  ? detailRow(
                      t('jobs.view.paymentStatus'),
                      <span className="text-xs">
                        {(() => {
                          if (!j.payment) {
                            return t('jobs.paymentPaidNoEvent', {
                              defaultValue: 'Fare paid',
                            });
                          }
                          const status = String(j.payment.status ?? '').toUpperCase();
                          const pi = j.payment.stripePaymentIntentId;
                          if (status === 'SUCCEEDED' || status === 'PAID') {
                            return pi
                              ? t('jobs.paymentLine', {
                                  pi,
                                  defaultValue: `Payment successful · Ref ${pi}`,
                                })
                              : t('jobs.paymentLineNoPi', {
                                  defaultValue: 'Payment successful',
                                });
                          }
                          if (status.includes('FAIL') || status.includes('CANCEL')) {
                            return t('jobs.paymentStatusFailed', {
                              defaultValue: 'Payment failed',
                            });
                          }
                          if (!status || status.includes('PEND') || status.includes('PROCESS')) {
                            return t('jobs.paymentStatusPending', {
                              defaultValue: 'Payment pending',
                            });
                          }
                          return t('jobs.paymentStatusGeneric', {
                            status: j.payment.status,
                            defaultValue: `Payment ${j.payment.status}`,
                          });
                        })()}
                      </span>,
                    )
                  : null}
              </dl>
              {j.assignment &&
              !j.assignment.paidAndConfirmed &&
              j.assignment.status === 'PENDING' ? (
                <p className="mt-3 text-xs text-clox-mute">
                  {t('jobs.pendingPaymentResumeHint', {
                    defaultValue:
                      'Bid accepted — complete card payment to lock this assignment so the carrier can begin the trip.',
                  })}
                </p>
              ) : null}
            </section>
          )}

          {(canEdit || showPublish || canCancel || role === AppRole.SENDER) && (
            <div className="flex flex-wrap items-center gap-2">
              {canEdit ? (
                <Link
                  to={`/jobs/${j.id}/edit`}
                  className="clox-btn clox-btn-secondary inline-flex"
                >
                  {j.editability?.mode === 'RECEIVER'
                    ? t('jobs.editReceiver')
                    : t('jobs.editJob')}
                </Link>
              ) : null}
              {(() => {
                const repeatAction = role === AppRole.SENDER ? canRepeatOrRepostJob(j.status) : null;
                if (!repeatAction) return null;
                return (
                  <Link
                    to={`/jobs/new?cloneFrom=${j.id}`}
                    className="clox-btn clox-btn-secondary inline-flex"
                  >
                    {repeatAction === 'book_again'
                      ? t('jobs.bookAgain', { defaultValue: 'Book again' })
                      : t('jobs.repostJob', { defaultValue: 'Repost job' })}
                  </Link>
                );
              })()}
              {showPublish ? (
                <Button
                  variant="cta"
                  disabled={publish.isPending || publishBlockedByFloor}
                  onClick={publishJobAction}
                >
                  {publish.isPending ? t('loading') : t('jobs.publish')}
                </Button>
              ) : null}
              {canCancel ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="text-clox-error border-clox-error/40 hover:bg-clox-error/5"
                  disabled={cancel.isPending}
                  onClick={cancelJobAction}
                >
                  {cancel.isPending ? t('loading') : t('jobs.cancelJob', { defaultValue: 'Cancel job' })}
                </Button>
              ) : null}
            </div>
          )}
          {waitingVerification ? (
            <Notice tone="warn">
              {t('jobs.waitingVerificationNotice', {
                defaultValue:
                  'Publish requested — this job is not live. Finish sender verification for Ops review, then publish again after approval.',
              })}{' '}
              <Link
                to={`/sender/onboarding?returnTo=${encodeURIComponent(`/jobs/${j.id}`)}`}
                className="font-semibold text-clox-orange hover:underline"
              >
                {t('jobs.openOnboarding', { defaultValue: 'Open verification' })}
              </Link>
            </Notice>
          ) : null}
          {j.status === 'CANCELLED' ? (
            <Notice tone="warn">
              {t('jobs.jobCancelledNotice', {
                defaultValue: 'This job has been cancelled. No bids can be accepted.',
              })}
            </Notice>
          ) : null}
          {j.editability?.mode === 'RECEIVER' ? (
            <p className="text-xs text-clox-mute">{t('jobs.editReceiverHint')}</p>
          ) : null}
          {publish.isError ? (
            <Notice tone="error">{getErrorDetail(publish.error)}</Notice>
          ) : null}

          <section>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-semibold text-clox-ink">
                  {t('jobs.proposalsTitle')}
                </h2>
                {(j.openProposalCount ?? openProposals.length) > 0 ? (
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-clox-orange dark:bg-orange-950/40 dark:text-orange-400">
                    {t('jobs.openBidsCount', {
                      count: j.openProposalCount ?? openProposals.length,
                    })}
                  </span>
                ) : null}
              </div>
              {sortedProposals.length > 1 ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-clox-faint">{t('jobs.sortBy', { defaultValue: 'Sort:' })}</span>
                  <button
                    type="button"
                    onClick={() => setProposalSort('recommended')}
                    className={cn(
                      'rounded px-2 py-0.5 font-medium transition',
                      proposalSort === 'recommended'
                        ? 'bg-clox-orange text-white'
                        : 'bg-clox-surface-alt text-clox-mute hover:text-clox-ink',
                    )}
                  >
                    {t('jobs.sortRecommended', { defaultValue: 'Recommended' })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProposalSort('price')}
                    className={cn(
                      'rounded px-2 py-0.5 font-medium transition',
                      proposalSort === 'price'
                        ? 'bg-clox-orange text-white'
                        : 'bg-clox-surface-alt text-clox-mute hover:text-clox-ink',
                    )}
                  >
                    {t('jobs.sortPrice', { defaultValue: 'Lowest Price' })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProposalSort('reliability')}
                    className={cn(
                      'rounded px-2 py-0.5 font-medium transition',
                      proposalSort === 'reliability'
                        ? 'bg-clox-orange text-white'
                        : 'bg-clox-surface-alt text-clox-mute hover:text-clox-ink',
                    )}
                  >
                    {t('jobs.sortReliability', { defaultValue: 'Reliability' })}
                  </button>
                </div>
              ) : null}
            </div>
            {sortedProposals.length === 0 ? (
              <p className="mt-2 text-sm text-clox-faint">{t('jobs.noBidsYet')}</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {sortedProposals.map((p) => (
                  <li
                    key={p.id}
                    className="rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        {(() => {
                          const masked = p.carrierCompanyIdMasked === true || !p.carrierCompany;
                          const reliability =
                            p.reliabilityScore ?? p.carrierCompany?.reliabilityScore ?? null;
                          return (
                            <>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-clox-ink">
                            {masked
                              ? p.carrierLabel
                              : p.carrierCompany?.tradingName ||
                                p.carrierCompany?.legalName ||
                                p.carrierLabel}
                            {!masked &&
                            p.carrierCompany?.tradingName &&
                            p.carrierCompany.legalName &&
                            p.carrierCompany.tradingName !== p.carrierCompany.legalName ? (
                              <span className="ml-1.5 text-xs font-normal text-clox-mute">
                                ({p.carrierCompany.legalName})
                              </span>
                            ) : null}
                          </p>
                          {typeof reliability === 'number' ? (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
                                reliability >= 90
                                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : reliability >= 75
                                    ? 'border border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300'
                                    : reliability >= 60
                                      ? 'border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                      : 'border border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
                              )}
                              title={t('companies.reliabilityScoreTooltip', {
                                defaultValue:
                                  'Carrier Reliability Score based on historical on-time delivery and breakdown records',
                              })}
                            >
                              <ShieldCheck className="h-3 w-3 shrink-0" />
                              <span>
                                {reliability}%{' '}
                                {t('companies.reliabilityShort', { defaultValue: 'Reliability' })}
                              </span>
                              {reliability >= 90 ? (
                                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                  ★ {t('companies.topRated', { defaultValue: 'Top Rated' })}
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </div>
                        {masked ? (
                          <p className="text-xs text-clox-faint">
                            {t('jobs.view.carrierMaskedHint', {
                              defaultValue:
                                'Carrier and driver details are shared on the completion invoice after delivery.',
                            })}
                          </p>
                        ) : (p.carrierCompany?.email ||
                            p.carrierCompany?.phone ||
                            p.carrierCompany?.abn) ? (
                          <p className="text-xs text-clox-mute">
                            {[
                              p.carrierCompany?.email,
                              p.carrierCompany?.phone,
                              p.carrierCompany?.abn ? `ABN ${p.carrierCompany.abn}` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        ) : null}
                        <p className="text-sm text-clox-mute">
                          {t('jobs.view.bidAmount', {
                            amount: formatDollars(p.amountIncGstCents),
                          })}
                          {p.etaMinutes != null
                            ? ` · ${t('jobs.view.etaMinutes', { minutes: p.etaMinutes })}`
                            : ''}
                          {p.vehicleClass ? ` · ${p.vehicleClass}` : ''}
                          {!masked && (p.vehicleRegistration || p.vehicleLabel)
                            ? ` (${[p.vehicleLabel, p.vehicleRegistration]
                                .filter(
                                  (val, i, arr) => Boolean(val) && arr.indexOf(val) === i,
                                )
                                .join(' · ')})`
                            : ''}
                        </p>
                        {!masked && (p.driver?.name || p.driver?.email) ? (
                          <p className="text-xs text-clox-faint">
                            {[
                              p.driver.name,
                              p.driver.email,
                              p.driver.licenceClass
                                ? `${t('validation.licenceClassLabel')}: ${p.driver.licenceClass}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        ) : null}
                        {j.siteInductionUrl && j.siteInductionMode === 'SHORTLIST_FIRST' ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {p.shortlistedAt ? (
                              <StatusPill tone="info">
                                ✓{' '}
                                {t('jobs.induction.shortlistedPill', {
                                  defaultValue: 'Shortlisted (link shared)',
                                })}
                              </StatusPill>
                            ) : p.status === 'SUBMITTED' ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={shortlistMutation.isPending}
                                onClick={() => shortlistMutation.mutate(p.id)}
                              >
                                {t('jobs.induction.shortlistCta', {
                                  defaultValue: 'Shortlist & share link',
                                })}
                              </Button>
                            ) : null}
                            {p.driverInducted ? (
                              <StatusPill tone="ok">
                                ✓{' '}
                                {t('jobs.induction.inductedBadge', {
                                  defaultValue: 'Site Inducted (Recommended)',
                                })}
                              </StatusPill>
                            ) : (
                              <StatusPill tone="neutral">
                                {t('jobs.induction.notInductedBadge', {
                                  defaultValue: 'Induction pending',
                                })}
                              </StatusPill>
                            )}
                            {p.driverInducted && p.inductionReference ? (
                              <span className="font-mono text-[11px] text-clox-mute">
                                {t('jobs.induction.refPrefix', { defaultValue: 'Ref:' })}{' '}
                                {p.inductionReference}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {masked && p.dgVerified ? (
                          <p className="mt-1 text-xs text-clox-mute">
                            {t('jobs.view.dgVerifiedMasked', {
                              defaultValue: 'Dangerous Goods documents verified for this offer.',
                            })}
                          </p>
                        ) : null}
                        {!masked && p.dgDocumentId ? (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-clox-border bg-clox-surface p-2 text-xs">
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              <FileText className="h-3.5 w-3.5 shrink-0 text-clox-orange" />
                              <span
                                className="truncate font-medium text-clox-ink"
                                title={p.dgDocumentFilename || undefined}
                              >
                                {p.dgDocumentFilename ||
                                  t('jobs.viewCarrierDgDoc', {
                                    defaultValue: 'Carrier DG Document',
                                  })}
                              </span>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="shrink-0 px-2 py-0.5 text-xs font-semibold"
                              onClick={() =>
                                void openDocumentContent(p.dgDocumentId!).catch((err) =>
                                  toast.error(getErrorDetail(err)),
                                )
                              }
                            >
                              {t('jobs.viewDoc', { defaultValue: 'View' })}
                            </Button>
                          </div>
                        ) : null}
                            </>
                          );
                        })()}
                      </div>
                      <StatusPill
                        tone={
                          p.status === 'ACCEPTED'
                            ? j.assignment?.paidAndConfirmed
                              ? 'ok'
                              : 'warn'
                            : p.status === 'SUBMITTED'
                              ? 'warn'
                              : 'neutral'
                        }
                      >
                        {p.status === 'ACCEPTED' &&
                        j.assignment &&
                        !j.assignment.paidAndConfirmed &&
                        j.assignment.status === 'PENDING'
                          ? t('jobs.lifecycle.acceptedPendingPayment', {
                              defaultValue: 'Accepted · pending payment',
                            })
                          : p.status === 'ACCEPTED' && j.assignment?.paidAndConfirmed
                            ? t('jobs.lifecycle.acceptedPaidLocked', {
                                defaultValue: 'Accepted · paid & locked',
                              })
                            : p.status}
                      </StatusPill>
                    </div>
                    {p.status === 'SUBMITTED' && (!j.assignment || j.assignment.status === 'CANCELLED') ? (
                      <Button
                        variant="cta"
                        className="mt-3"
                        disabled={accept.isPending || previewingProposalId !== null}
                        onClick={() => {
                          if (previewingProposalId !== null || accept.isPending) return;
                          setPreviewingProposalId(p.id);
                          void (async () => {
                            try {
                              let feeLine = '';
                              try {
                                const preview = await previewProposalCharge(id, p.id);
                                if (preview.feePercent > 0) {
                                  feeLine =
                                    preview.mode === 'EXCLUSIVE'
                                      ? `\n\n${t('jobs.feeExclusiveBreakdown', {
                                          defaultValue:
                                            'Platform fee {{feePercent}}% (exclusive): base {{base}} + fee {{fee}} = charge {{total}}',
                                          feePercent: preview.feePercent,
                                          base: formatDollars(preview.baseIncGstCents),
                                          fee: formatDollars(preview.feeIncGstCents),
                                          total: formatDollars(preview.chargeIncGstCents),
                                        })}`
                                      : `\n\n${t('jobs.feeInclusiveBreakdown', {
                                          defaultValue:
                                            'Total {{total}} includes {{feePercent}}% platform fee (≈ {{fee}})',
                                          feePercent: preview.feePercent,
                                          fee: formatDollars(preview.feeIncGstCents),
                                          total: formatDollars(preview.chargeIncGstCents),
                                        })}`;
                                } else {
                                  feeLine = `\n\n${t('jobs.feeNoneBreakdown', {
                                    defaultValue: 'Charge total: {{total}} (no platform fee)',
                                    total: formatDollars(preview.chargeIncGstCents),
                                  })}`;
                                }
                              } catch {
                                feeLine = `\n\n${t('jobs.feePreviewUnavailable', {
                                  defaultValue: `Proposal amount ${formatDollars(p.amountIncGstCents)} (fee preview unavailable)`,
                                  amount: formatDollars(p.amountIncGstCents),
                                })}`;
                              }
                              const ok = await confirm({
                                title: t('confirm.acceptProposalTitle'),
                                description: `${t('confirm.acceptProposalBody')}${feeLine}`,
                                confirmLabel: t('jobs.acceptAndCharge'),
                              });
                              if (ok) accept.mutate(p.id);
                            } finally {
                              setPreviewingProposalId(null);
                            }
                          })();
                        }}
                      >
                        {previewingProposalId === p.id
                          ? t('loading', { defaultValue: 'Loading…' })
                          : t('jobs.acceptAndCharge')}
                      </Button>
                    ) : p.status === 'ACCEPTED' &&
                      j.assignment &&
                      !j.assignment.paidAndConfirmed &&
                      j.assignment.status === 'PENDING' ? (
                      <Button
                        variant="cta"
                        className="mt-3"
                        disabled={resumePayment.isPending}
                        onClick={() => resumePayment.mutate()}
                      >
                        {resumePayment.isPending
                          ? t('loading')
                          : t('jobs.completePayment', { defaultValue: 'Complete payment' })}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {openProposals.length === 0 && j.assignment?.paidAndConfirmed && j.assignment.status !== 'CANCELLED' ? (
            <div className="space-y-2">
              <Notice tone="success">{t('jobs.jobPaidLocked')}</Notice>
              <Link
                to={`/jobs/${j.id}/track`}
                className="text-sm text-clox-orange hover:underline"
              >
                {t('jobs.openLiveTrack')}
              </Link>
            </div>
          ) : null}
          {scaChallenge ? (
            <ScaPaymentConfirm
              clientSecret={scaChallenge.clientSecret}
              customerSessionClientSecret={scaChallenge.customerSessionClientSecret}
              publishableKey={scaChallenge.publishableKey}
              stripeStatus={scaChallenge.stripeStatus}
              amountIncGstCents={scaChallenge.amountIncGstCents}
              onCancel={() => setScaChallenge(null)}
              onSucceeded={async () => {
                const synced = await syncJobPayment(id);
                await applyAcceptResult(synced);
              }}
            />
          ) : null}
          {acceptMsg ? (
            <Notice tone={j.assignment?.paidAndConfirmed ? 'success' : 'warn'}>
              {acceptMsg}
            </Notice>
          ) : null}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-4">
          <section className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
            <h2 className="font-display text-sm font-semibold text-clox-ink">
              {t('jobs.view.sectionCargo')}
            </h2>
            <dl className="mt-3 space-y-2">
              {detailRow(
                t('jobs.view.weight'),
                j.deadWeightKg != null ? `${j.deadWeightKg} kg` : t('dash'),
              )}
              {detailRow(
                t('jobs.view.dims'),
                j.lengthCm != null && j.widthCm != null && j.heightCm != null
                  ? t('jobs.wizard.summaryDims', {
                      l: j.lengthCm,
                      w: j.widthCm,
                      h: j.heightCm,
                    })
                  : t('dash'),
              )}
              {detailRow(
                t('jobs.view.chargeable'),
                j.chargeableWeightKg != null
                  ? `${j.chargeableWeightKg} kg`
                  : t('dash'),
              )}
              {detailRow(
                t('jobs.view.dg'),
                j.requiresDg ? t('jobs.view.dgYes') : t('jobs.view.dgNo'),
              )}
              {j.minVehicleClass
                ? detailRow(t('jobs.view.minClass'), j.minVehicleClass)
                : null}
              {j.requiredTrailerBodyType
                ? detailRow(
                    t('jobs.view.trailerBodyType', { defaultValue: 'Trailer type' }),
                    formatTrailerBodyLabel(j.requiredTrailerBodyType) ?? j.requiredTrailerBodyType,
                  )
                : null}
              {j.requiresMezzanineFloor
                ? detailRow(
                    t('jobs.view.mezzanineFloor', { defaultValue: 'Mezzanine floor' }),
                    t('jobs.view.mezzanineFloorYes', { defaultValue: 'Required (Mezz Decks)' }),
                  )
                : null}
            </dl>
            {j.requiresDg && j.dgDocumentId ? (
              <div className="mt-3 border-t border-clox-border pt-3">
                <div className="rounded-lg border border-clox-border bg-clox-surface p-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-clox-orange/10 text-clox-orange">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-clox-mute">
                        {t('jobs.dgDocSectionTitle', { defaultValue: 'DG Declaration' })}
                      </p>
                      <p
                        className="truncate text-xs font-semibold text-clox-ink"
                        title={j.dgDocumentFilename || 'DG Declaration / SDS'}
                      >
                        {j.dgDocumentFilename || 'DG Declaration / SDS'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-clox-border/60 pt-2 text-[11px]">
                    <span className="font-medium text-[var(--status-ok)]">
                      ✓ {t('jobs.dgDocVerifiedAttached', { defaultValue: 'Attached' })}
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="shrink-0 px-2.5 py-1 text-xs font-semibold"
                      onClick={() =>
                        void openDocumentContent(j.dgDocumentId!).catch((err) =>
                          toast.error(getErrorDetail(err)),
                        )
                      }
                    >
                      {t('jobs.viewDgDoc', { defaultValue: 'View Document' })}
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          <section className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
            <h2 className="font-display text-sm font-semibold text-clox-ink">
              {t('jobs.siteAccess.sectionTitle')}
            </h2>
            <dl className="mt-3 space-y-2">
              {detailRow(
                t('jobs.siteAccess.maneuverabilityLabel'),
                formatManeuverabilityLabel(j.siteManeuverability),
              )}
              {detailRow(
                t('jobs.siteAccess.facilityLabel'),
                formatFacilityLabel(j.siteFacility),
              )}
              {j.siteInductionUrl || (j.stops ?? []).some((s) => Boolean(s.siteInductionUrl))
                ? detailRow(
                    t('jobs.induction.detailLabel', { defaultValue: 'Site induction' }),
                    <div className="space-y-2">
                      {j.siteInductionUrl ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={j.siteInductionUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="break-all text-xs font-semibold text-clox-orange hover:underline"
                          >
                            {t('jobs.induction.openLink', { defaultValue: 'Open induction link ↗' })}
                          </a>
                          {j.status !== 'COMPLETED' && j.status !== 'CANCELLED' ? (
                            <button
                              type="button"
                              className="text-xs font-medium text-clox-mute underline hover:text-clox-ink"
                              onClick={() => {
                                setEditInductionUrl(j.siteInductionUrl ?? '');
                                setEditInductionNotes(j.siteInductionNotes ?? '');
                                setEditInductionOpen((v) => !v);
                              }}
                            >
                              {editInductionOpen
                                ? t('cancel')
                                : t('jobs.induction.editLinkCta', { defaultValue: 'Edit link / notes' })}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                      {j.siteInductionNotes && !editInductionOpen ? (
                        <p className="text-xs text-clox-mute">{j.siteInductionNotes}</p>
                      ) : null}
                      {editInductionOpen ? (
                        <div className="space-y-2 rounded-clox-sm border border-clox-border bg-clox-surface p-2.5">
                          <Field
                            className="mb-0"
                            type="url"
                            label={t('jobs.induction.urlLabel', {
                              defaultValue: 'Third-party induction URL (https://)',
                            })}
                            value={editInductionUrl}
                            onChange={(e) => setEditInductionUrl(e.target.value)}
                          />
                          <Field
                            className="mb-0"
                            label={t('jobs.induction.notesLabel', {
                              defaultValue: 'Site induction instructions (optional)',
                            })}
                            value={editInductionNotes}
                            onChange={(e) => setEditInductionNotes(e.target.value)}
                          />
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setEditInductionOpen(false)}
                            >
                              {t('cancel')}
                            </Button>
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              disabled={updateInductionMutation.isPending}
                              onClick={() => updateInductionMutation.mutate()}
                            >
                              {updateInductionMutation.isPending
                                ? t('loading')
                                : t('jobs.induction.saveUpdatedLinkCta', {
                                    defaultValue: 'Save & notify driver',
                                  })}
                            </Button>
                          </div>
                        </div>
                      ) : null}
                      {j.assignment ? (
                        <div className="mt-1.5 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill
                              tone={inductionStatusTone(
                                j.assignment.inductionStatus ??
                                  (j.assignment.driverInductionConfirmedAt
                                    ? 'COMPLETED'
                                    : 'NOT_STARTED'),
                              )}
                            >
                              {inductionStatusLabel(
                                t,
                                j.assignment.inductionStatus ??
                                  (j.assignment.driverInductionConfirmedAt
                                    ? 'COMPLETED'
                                    : 'NOT_STARTED'),
                              )}
                            </StatusPill>
                            {(j.assignment.inductionStatus === 'COMPLETED' ||
                              j.assignment.driverInductionConfirmedAt) ? (
                              <span className="text-[11px] font-medium text-clox-mute">
                                {t('jobs.induction.declaredByDriver', {
                                  defaultValue: 'Declared by driver',
                                })}
                              </span>
                            ) : null}
                            {j.assignment.driverInductionPreviouslyCompleted ? (
                              <StatusPill tone="info">
                                {t('jobs.induction.previouslyInductedBadge', {
                                  defaultValue: 'Previously inducted',
                                })}
                              </StatusPill>
                            ) : null}
                            {j.assignment.driverInductionReference ? (
                              <span className="font-mono text-[11px] text-clox-mute">
                                {t('jobs.induction.refPrefix', { defaultValue: 'Ref:' })}{' '}
                                {j.assignment.driverInductionReference}
                              </span>
                            ) : null}
                          </div>
                          {j.assignment.inductionStatus !== 'COMPLETED' &&
                          j.assignment.inductionDeadlineAt ? (
                            <p className="text-xs text-clox-mute">
                              {t('jobs.induction.completeBy', {
                                deadline: formatDateTime(j.assignment.inductionDeadlineAt),
                                defaultValue: 'Complete by {{deadline}}',
                              })}
                            </p>
                          ) : null}
                          {j.assignment.inductionStatus === 'OVERDUE' ? (
                            <p className="text-xs font-medium text-clox-danger">
                              {t('jobs.induction.overdueSenderAlert', {
                                defaultValue:
                                  'Induction deadline passed — contact the carrier or reassign this job.',
                              })}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                      {(j.stops ?? []).filter((s) => Boolean(s.siteInductionUrl)).length > 0 ? (
                        <ul className="mt-2 space-y-1.5 border-t border-clox-border-soft pt-2">
                          {(j.stops ?? [])
                            .filter((s) => Boolean(s.siteInductionUrl))
                            .map((s) => {
                              const stProg = j.assignment?.stopInductions?.find(
                                (sp) => sp.jobStopId === s.id,
                              );
                              const stStatus = stProg?.confirmedAt
                                ? 'COMPLETED'
                                : j.assignment?.inductionStatus === 'OVERDUE'
                                  ? 'OVERDUE'
                                  : 'NOT_STARTED';
                              return (
                                <li key={s.id} className="text-xs">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-clox-ink">
                                      {s.stopType} ({s.suburb || s.label || `#${s.sequence + 1}`}):
                                    </span>
                                    <a
                                      href={s.siteInductionUrl!}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="font-medium text-clox-orange hover:underline"
                                    >
                                      {t('jobs.induction.openLink', {
                                        defaultValue: 'Open induction link ↗',
                                      })}
                                    </a>
                                    {j.assignment ? (
                                      <>
                                        <StatusPill tone={inductionStatusTone(stStatus)}>
                                          {inductionStatusLabel(t, stStatus)}
                                        </StatusPill>
                                        {stStatus === 'COMPLETED' ? (
                                          <span className="text-[11px] text-clox-mute">
                                            {t('jobs.induction.declaredByDriver', {
                                              defaultValue: 'Declared by driver',
                                            })}
                                            {stProg?.reference ? ` · Ref: ${stProg.reference}` : ''}
                                          </span>
                                        ) : null}
                                      </>
                                    ) : null}
                                  </div>
                                </li>
                              );
                            })}
                        </ul>
                      ) : null}
                    </div>,
                  )
                : null}
              {detailRow(
                t('jobs.siteAccess.disclaimerLabel'),
                j.siteDisclaimerAcceptedAt ? (
                  <span className="text-xs font-medium text-[var(--status-ok)]">
                    ✓ Accepted ({new Date(j.siteDisclaimerAcceptedAt).toLocaleDateString()})
                  </span>
                ) : (
                  <span className="text-xs text-clox-faint">—</span>
                ),
              )}
            </dl>
          </section>

          <section className="rounded-clox-md border border-clox-border bg-clox-surface-alt p-4">
            <h2 className="font-display text-sm font-semibold text-clox-ink">
              {t('jobs.view.sectionReceiver')}
            </h2>
            <dl className="mt-3 space-y-2">
              {detailRow(t('jobs.receiverName'), j.receiverName || t('dash'))}
              {detailRow(t('jobs.receiverEmail'), j.receiverEmail || t('dash'))}
              {detailRow(t('jobs.receiverPhone'), j.receiverPhone || t('dash'))}
              {j.receiverAltEmail
                ? detailRow(
                    t('jobs.receiverAltEmail', { defaultValue: 'Alternate Email' }),
                    j.receiverAltEmail,
                  )
                : null}
              {j.receiverAltPhone
                ? detailRow(
                    t('jobs.receiverAltPhone', { defaultValue: 'Alternate Phone' }),
                    j.receiverAltPhone,
                  )
                : null}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
