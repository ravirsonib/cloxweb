import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText, ShieldCheck } from 'lucide-react';
import {
  acceptProposal,
  approveTripExceptionReplacement,
  cancelJob,
  getErrorDetail,
  getSenderJob,
  getSenderOnboarding,
  isAxiosError,
  openDocumentContent,
  previewProposalCharge,
  rejectTripExceptionReplacement,
  requestPublishJob,
  shortlistProposal,
  syncJobPayment,
  updateJobSiteInduction,
  type AcceptProposalResult,
} from '@/lib/api';
import { JobRateFloorPanel } from '@/components/job-rate-floor-panel';
import { ScaPaymentConfirm } from '@/components/stripe/ScaPaymentConfirm';
import { useRateFloorPreview } from '@/lib/use-rate-floor-preview';
import {
  Button,
  Field,
  InfoHint,
  Notice,
  PhoneLink,
  RefCodeBadge,
  StatusPill,
  maskPhoneNumber,
  useConfirm,
  useToast,
} from '@/components/ui';
import { LoadingBlock } from '@/components/status-blocks';
import { cn } from '@/lib/cn';
import { formatDollars } from '@/lib/currency';
import { formatDateTime } from '@/lib/datetime';
import {
  formatDurationMinutes,
  formatEnumLabel,
  formatVehicleClassLabel,
} from '@/lib/status-tone';
import {
  inductionStatusLabel,
  inductionStatusTone,
} from '@/lib/site-induction';
import {
  resolveSenderAssignmentStatusLabel,
  resolveSenderJobLifecycleDisplay,
} from '@/lib/sender-job-lifecycle';
import { formatTrailerBodyLabel } from '@/lib/trailer-equipment';
import { AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import {
  canRepeatOrRepostJob,
  formatFacilityLabel,
  formatManeuverabilityLabel,
  formatPickupWhen,
  formatWhen,
} from './job-helpers';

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
      if (job.data?.requiresSiteInduction && !job.data?.siteInductionUrl) {
        setEditInductionUrl('');
        setEditInductionNotes(job.data.siteInductionNotes ?? '');
      }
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
  const hasPublishRequest = j.status === 'DRAFT' && Boolean(j.publishRequestedAt);
  const waitingVerification = hasPublishRequest && !canPublishLive;
  const readyToPublish = hasPublishRequest && canPublishLive;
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

  const detailRow = (label: ReactNode, value: ReactNode) => (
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
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-clox-ink">
              {j.title ?? t('jobs.fallbackTitle')}
            </h1>
            <RefCodeBadge code={j.refCode} fallbackId={j.id} size="sm" />
          </div>
          {j.poReference ? (
            <p className="mt-1 font-mono text-xs font-semibold text-clox-ink">
              {t('jobs.poReferenceShort', { defaultValue: 'PO / Consignment' })}: {j.poReference}
            </p>
          ) : null}
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-clox-mute">
            <span>
              {pricingLabel}
              {j.minVehicleClass
                ? ` · ${t('jobs.view.minTruckNeeded', { defaultValue: 'Min. truck needed:' })} ${formatVehicleClassLabel(j.minVehicleClass)}`
                : ''}
              {j.recommendedVehicleClass &&
              (!j.minVehicleClass ||
                j.recommendedVehicleClass.toUpperCase() !== j.minVehicleClass.toUpperCase())
                ? ` · ${t('jobs.view.recClass')} ${formatVehicleClassLabel(j.recommendedVehicleClass)}`
                : ''}
            </span>
            {j.minVehicleClass ? (
              <InfoHint
                label="Minimum truck size explanation"
                text={t('jobs.view.minTruckNeededHint', {
                  defaultValue:
                    'Smallest truck class required for your cargo. Verified carriers may also bid with a larger truck that can safely carry your load.',
                })}
              />
            ) : null}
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
          const lifecycle = resolveSenderJobLifecycleDisplay(j, {
            isSenderVerified: canPublishLive,
          });
          const isInTransit = j.status === 'IN_TRANSIT';
          const canTrack = Boolean(
            isInTransit || j.assignment?.paidAndConfirmed || j.trip?.id,
          );
          return (
            <div className="flex flex-wrap items-center gap-2">
              {canTrack ? (
                <Link
                  to={`/jobs/${j.id}/track`}
                  className={
                    isInTransit
                      ? 'clox-btn clox-btn-cta inline-flex items-center gap-1.5 text-xs'
                      : 'clox-btn clox-btn-secondary inline-flex items-center gap-1.5 text-xs'
                  }
                >
                  {isInTransit ? (
                    <span
                      className="h-2 w-2 rounded-full bg-emerald-300 animate-pulse"
                      aria-hidden
                    />
                  ) : null}
                  {isInTransit
                    ? t('jobs.trackLiveCta', { defaultValue: 'Track live →' })
                    : t('jobs.viewTrackingCta', { defaultValue: 'Track shipment →' })}
                </Link>
              ) : null}
              <StatusPill tone={lifecycle.tone}>
                {t(lifecycle.labelKey, { defaultValue: lifecycle.defaultLabel })}
              </StatusPill>
            </div>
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
            {formatEnumLabel(j.openException.kind)} · {formatEnumLabel(j.openException.phase)} ·{' '}
            {formatEnumLabel(j.openException.status)}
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
                    ? formatDurationMinutes(j.route.durationMinutes)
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
                  ? j.estimate.exGstCents != null &&
                    j.estimate.incGstCents === j.estimate.exGstCents
                    ? `${formatDollars(j.estimate.incGstCents)} (no GST)`
                    : t('jobs.estimateIncGst', {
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
              senderFee={j.senderFee ?? null}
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
                        {formatEnumLabel(s.stopType)} ·{' '}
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
                      {s.pickupContactName || s.pickupContactEmail || s.pickupContactPhone ? (
                        <span className="text-xs text-clox-faint">
                          {[s.pickupContactName, s.pickupContactEmail, s.pickupContactPhone]
                            .filter(Boolean)
                            .join(' · ')}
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
              {j.assignment &&
              j.requiresSiteInduction &&
              !j.siteInductionUrl &&
              !editInductionOpen &&
              j.status !== 'COMPLETED' &&
              j.status !== 'CANCELLED' ? (
                <div className="mt-3 rounded-clox-md border border-amber-300/70 bg-amber-50/70 p-3.5 dark:border-amber-800/60 dark:bg-amber-950/30">
                  <p className="text-xs font-semibold text-clox-ink">
                    {t('jobs.induction.postAcceptTitle', {
                      defaultValue: 'Site induction required — share a link (optional)',
                    })}
                  </p>
                  <p className="mt-0.5 text-xs text-clox-mute">
                    {t('jobs.induction.postAcceptHint', {
                      defaultValue:
                        'If your site uses an online induction portal, paste the link below for the assigned driver. If induction is completed at the gate without a link, the driver can still mark induction done on their trip screen.',
                    })}
                  </p>
                  <div className="mt-2.5 space-y-2">
                    <Field
                      className="mb-0"
                      type="url"
                      label={t('jobs.induction.urlOptionalLabel', {
                        defaultValue: 'Site induction URL (optional, https://)',
                      })}
                      placeholder="https://site-induction.example.com.au/..."
                      value={editInductionUrl}
                      onChange={(e) => setEditInductionUrl(e.target.value)}
                    />
                    <Field
                      className="mb-0"
                      label={t('jobs.induction.notesLabel', {
                        defaultValue: 'Site instructions / PPE (optional)',
                      })}
                      placeholder={t('jobs.induction.notesPlaceholder', {
                        defaultValue: 'e.g. Bring hi-vis vest and steel-cap boots',
                      })}
                      value={editInductionNotes}
                      onChange={(e) => setEditInductionNotes(e.target.value)}
                    />
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={updateInductionMutation.isPending || !editInductionUrl.trim()}
                        onClick={() => updateInductionMutation.mutate()}
                      >
                        {updateInductionMutation.isPending
                          ? t('saving', { defaultValue: 'Saving…' })
                          : t('jobs.induction.sendLinkCta', {
                              defaultValue: 'Send induction link to driver',
                            })}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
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
          ) : readyToPublish ? (
            <Notice tone="success">
              {t('jobs.readyToPublishNotice', {
                defaultValue:
                  'Your account is verified — this draft is ready. Click Publish above to make it live for carrier bids.',
              })}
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
                              p.carrierCompany?.phone
                                ? maskPhoneNumber(p.carrierCompany.phone)
                                : null,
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
                            ? ` · ETA ${formatDurationMinutes(p.etaMinutes)}`
                            : ''}
                          {p.vehicleClass ? ` · ${formatVehicleClassLabel(p.vehicleClass)}` : ''}
                          {p.vehicleClass &&
                          j.minVehicleClass &&
                          p.vehicleClass.toUpperCase() !== j.minVehicleClass.toUpperCase()
                            ? ` (${t('jobs.view.largerTruckNote', { defaultValue: 'larger truck' })})`
                            : ''}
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
                            : formatEnumLabel(p.status)}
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
                              let totalChargeCents = p.amountIncGstCents;
                              let reusesPriorCharge = false;
                              let gstPercent = 10;
                              let previewExGstCents: number | null = null;
                              let previewGstCents: number | null = null;
                              try {
                                const preview = await previewProposalCharge(id, p.id);
                                totalChargeCents = preview.chargeIncGstCents;
                                reusesPriorCharge = Boolean(preview.reusesPriorCharge);
                                if (typeof preview.gstPercent === 'number' && Number.isFinite(preview.gstPercent)) {
                                  gstPercent = preview.gstPercent;
                                }
                                if (typeof preview.chargeExGstCents === 'number') {
                                  previewExGstCents = preview.chargeExGstCents;
                                }
                                if (typeof preview.chargeGstCents === 'number') {
                                  previewGstCents = preview.chargeGstCents;
                                }
                                if (reusesPriorCharge) {
                                  feeLine = `\n\n${t('jobs.rescueReusePriorChargeNotice', {
                                    defaultValue:
                                      'No additional card charge — your previously paid fare ({{total}} inc GST) will be reused for this rescue carrier.',
                                    total: formatDollars(
                                      preview.priorChargeIncGstCents ?? preview.chargeIncGstCents,
                                    ),
                                  })}`;
                                } else if (preview.feePercent > 0) {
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
                              const gstDivisor = 1 + (gstPercent > 0 ? gstPercent / 100 : 0);
                              const exGstCents =
                                previewExGstCents ?? Math.round(totalChargeCents / gstDivisor);
                              const gstCents =
                                previewGstCents ?? totalChargeCents - exGstCents;
                              const gstSummary =
                                gstPercent > 0
                                  ? `\nTax breakdown: ${formatDollars(exGstCents)} ex-GST + ${formatDollars(gstCents)} GST (${gstPercent}%) = ${formatDollars(totalChargeCents)} inc. GST`
                                  : `\nTax breakdown: No GST (0%) — Total ${formatDollars(totalChargeCents)}`;
                              const ok = await confirm({
                                title: t('confirm.acceptProposalTitle'),
                                description: `${t('confirm.acceptProposalBody')}${feeLine}${gstSummary}`,
                                confirmLabel: reusesPriorCharge
                                  ? t('jobs.acceptRescueNoNewCharge', {
                                      defaultValue: 'Accept rescue carrier (no new charge)',
                                    })
                                  : t('jobs.acceptAndCharge'),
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
                <span className="inline-flex items-center gap-1">
                  {t('jobs.view.chargeable')}
                  <InfoHint
                    label="Chargeable weight explanation"
                    text={t('jobs.view.chargeableHint', {
                      defaultValue:
                        'The greater of actual dead weight or volumetric (cubic) weight. Determines the minimum vehicle class required.',
                    })}
                  />
                </span>,
                j.chargeableWeightKg != null
                  ? `${j.chargeableWeightKg.toLocaleString()} kg`
                  : t('dash'),
              )}
              {detailRow(
                t('jobs.view.dg'),
                j.requiresDg ? t('jobs.view.dgYes') : t('jobs.view.dgNo'),
              )}
              {j.minVehicleClass
                ? detailRow(
                    <span className="inline-flex items-center gap-1">
                      {t('jobs.view.minTruckNeededShort', { defaultValue: 'Min. truck needed' })}
                      <InfoHint
                        label="Minimum truck class explanation"
                        text={t('jobs.view.minTruckNeededHint', {
                          defaultValue:
                            'Smallest truck class required for your cargo. Verified carriers may also bid with a larger truck that can safely carry your load.',
                        })}
                      />
                    </span>,
                    formatVehicleClassLabel(j.minVehicleClass),
                  )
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
              {j.requiresSiteInduction ||
              j.siteInductionUrl ||
              (j.stops ?? []).some((s) => Boolean(s.siteInductionUrl))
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
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusPill tone="warn">
                            {j.status === 'ASSIGNED' || j.status === 'IN_TRANSIT'
                              ? 'Induction link needed for driver'
                              : 'Required — share link after bid accept'}
                          </StatusPill>
                          {j.status !== 'COMPLETED' && j.status !== 'CANCELLED' ? (
                            <button
                              type="button"
                              className="text-xs font-semibold text-clox-orange underline"
                              onClick={() => {
                                setEditInductionUrl('');
                                setEditInductionNotes(j.siteInductionNotes ?? '');
                                setEditInductionOpen((v) => !v);
                              }}
                            >
                              {editInductionOpen ? t('cancel') : 'Add induction link'}
                            </button>
                          ) : null}
                        </div>
                      )}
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
                          {j.assignment.inductionStatus === 'OVERDUE' &&
                          j.status !== 'IN_TRANSIT' &&
                          j.status !== 'COMPLETED' &&
                          j.trip?.status !== 'AT_PICKUP' &&
                          j.trip?.status !== 'IN_TRANSIT' &&
                          j.trip?.status !== 'AT_DROPOFF' &&
                          j.trip?.status !== 'COMPLETED' ? (
                            <p className="text-xs font-medium text-clox-danger">
                              {t('jobs.induction.overdueSenderAlert', {
                                defaultValue:
                                  'Induction not yet confirmed by the deadline. The driver must confirm induction before starting the trip — contact CLOX Support if you need assistance.',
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
                    ✓ Accepted (
                    {new Date(j.siteDisclaimerAcceptedAt).toLocaleDateString('en-AU', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                    )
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
              {detailRow(
                t('jobs.receiverPhone'),
                j.receiverPhone ? <PhoneLink phone={j.receiverPhone} /> : t('dash'),
              )}
              {j.receiverAltEmail
                ? detailRow(
                    t('jobs.receiverAltEmail', { defaultValue: 'Alternate Email' }),
                    j.receiverAltEmail,
                  )
                : null}
              {j.receiverAltPhone
                ? detailRow(
                    t('jobs.receiverAltPhone', { defaultValue: 'Alternate Phone' }),
                    <PhoneLink phone={j.receiverAltPhone} />,
                  )
                : null}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}

