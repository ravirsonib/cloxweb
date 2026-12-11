import { useQuery } from '@tanstack/react-query';
import { Link, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IdentitySummary } from '@/components/identity-summary';
import { DashboardPage } from '@/pages/dashboard-page';
import { StateMasterDashboard, LocalBdeDashboard } from '@/pages/ops-dashboard-pages';
import { LoadingBlock } from '@/components/status-blocks';
import { Notice, dataCardClassName } from '@/components/ui';
import { getErrorDetail, getIdentityMe, listSenderJobs } from '@/lib/api';
import { cn } from '@/lib/cn';
import { DRIVER_DOCS_ICON, navIconForPath } from '@/lib/nav-icons';
import { AdminRole, AppRole } from '@/shared/types';
import { useAuthStore } from '@/stores/auth-store';
import type { LucideIcon } from 'lucide-react';

export function HomePage() {
  const role = useAuthStore((s) => s.role);

  if (role === AdminRole.SUPER_ADMIN) {
    return <DashboardPage />;
  }

  return <RoleHomePage />;
}

function HomeLink({
  to,
  title,
  hint,
  icon,
}: {
  to: string;
  title: string;
  hint: string;
  icon?: LucideIcon;
}) {
  const Glyph = icon ?? navIconForPath(to);
  return (
    <Link to={to} className={cn('block h-full', dataCardClassName)}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-clox-surface-alt text-clox-orange">
          <Glyph className="h-[18px] w-[18px]" aria-hidden strokeWidth={1.85} />
        </span>
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold text-clox-ink">{title}</p>
          <p className="mt-1 text-sm text-clox-mute">{hint}</p>
        </div>
      </div>
    </Link>
  );
}

function RoleHomePage() {
  const { t } = useTranslation('common');
  const role = useAuthStore((s) => s.role);
  const email = useAuthStore((s) => s.email);

  const me = useQuery({
    queryKey: ['identity', 'me'],
    queryFn: () => getIdentityMe(),
  });

  const senderJobs = useQuery({
    queryKey: ['jobs', 'sender'],
    queryFn: () => listSenderJobs(),
    enabled: role === AppRole.SENDER,
    staleTime: 30_000,
  });

  const inTransitJobs = (senderJobs.data ?? []).filter((j) => j.status === 'IN_TRANSIT');

  const isOps = role === AdminRole.STATE_MASTER || role === AdminRole.LOCAL_BDE;
  const isMarketplace =
    role === AppRole.SENDER ||
    role === AppRole.TRANSPORT_COMPANY ||
    role === AppRole.DRIVER;

  if (
    isOps &&
    me.data?.kind === 'admin' &&
    me.data.opsEligible === false
  ) {
    return <Navigate to="/partner/onboarding" replace />;
  }

  if (role === AdminRole.STATE_MASTER) {
    return <StateMasterDashboard />;
  }

  if (role === AdminRole.LOCAL_BDE) {
    return <LocalBdeDashboard />;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-bold text-clox-ink sm:text-3xl">
          {t('home.title')}
        </h1>
      </div>
      <p className="mt-2 text-sm text-clox-mute">
        {t('home.signedInAs')} <span className="font-medium text-clox-ink">{email}</span>
      </p>

      {me.isLoading ? (
        <div className="mt-6">
          <LoadingBlock label={t('loading')} />
        </div>
      ) : null}

      {me.isError ? (
        <Notice tone="error" className="mt-4">
          {getErrorDetail(me.error)}
        </Notice>
      ) : null}

      {me.data ? <IdentitySummary me={me.data} className="clox-card mt-6 p-5" /> : null}

      {role === AppRole.SENDER && inTransitJobs.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-clox-md border border-clox-orange/40 bg-orange-50/70 px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 animate-pulse"
              aria-hidden
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-clox-ink">
                {inTransitJobs.length === 1
                  ? t('home.oneShipmentInTransit', {
                      defaultValue: '1 shipment currently in transit',
                    })
                  : t('home.manyShipmentsInTransit', {
                      count: inTransitJobs.length,
                      defaultValue: `${inTransitJobs.length} shipments currently in transit`,
                    })}
              </p>
              <p className="truncate text-xs text-clox-mute">
                {inTransitJobs[0]?.refCode ? `${inTransitJobs[0].refCode} · ` : ''}
                {inTransitJobs[0]?.title ?? ''}
              </p>
            </div>
          </div>
          <Link
            to={
              inTransitJobs.length === 1
                ? `/jobs/${inTransitJobs[0]!.id}/track`
                : '/jobs'
            }
            className="clox-btn clox-btn-cta shrink-0 text-xs"
          >
            {t('jobs.trackLiveCta', { defaultValue: 'Track live →' })}
          </Link>
        </div>
      ) : null}

      <h2 className="mt-8 font-display text-lg font-semibold text-clox-ink">
        {t('home.shortcuts')}
      </h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {role === AppRole.SENDER ? (
          <>
            <HomeLink
              to="/jobs/new"
              title={t('home.postJobTitle', { defaultValue: 'Post a job' })}
              hint={t('home.postJobReadyHint', {
                defaultValue: 'Create a freight consignment and invite carrier bids.',
              })}
            />
            <HomeLink to="/jobs" title={t('home.jobsTitle')} hint={t('home.jobsHint')} />
            <HomeLink
              to="/spend"
              title={t('nav.senderSpend', { defaultValue: 'Spend & Invoices' })}
              hint={t('home.senderSpendHint', {
                defaultValue: 'Review freight outlay, GST tax credits, and payment status.',
              })}
            />
            <HomeLink
              to="/surcharges"
              title={t('home.surchargesTitle')}
              hint={t('home.surchargesHint')}
            />
            <HomeLink
              to="/sender/onboarding"
              title={t('home.senderOnboardingTitle')}
              hint={t('home.senderOnboardingHint')}
            />
          </>
        ) : null}
        {role === AppRole.TRANSPORT_COMPANY ? (
          <>
            <HomeLink
              to="/market"
              title={t('home.jobBoardTitle')}
              hint={t('home.jobBoardHint')}
            />
            <HomeLink
              to="/assignments"
              title={t('home.assignmentsTitle')}
              hint={t('home.assignmentsHint')}
            />
            <HomeLink
              to="/carrier/fleet"
              title={t('nav.fleet', { defaultValue: 'Fleet' })}
              hint={t('home.carrierFleetHint', {
                defaultValue: 'Manage prime movers, trailers, RWC/COI compliance, and live map.',
              })}
            />
            <HomeLink
              to="/carrier/earnings"
              title={t('nav.carrierEarnings', { defaultValue: 'Earnings & Payouts' })}
              hint={t('home.carrierEarningsHint', {
                defaultValue: 'Track completed trip payouts and bank transfers.',
              })}
            />
            <HomeLink
              to="/carrier/onboarding"
              title={t('home.carrierOnboardingTitle')}
              hint={t('home.carrierOnboardingHint')}
            />
          </>
        ) : null}
        {role === AppRole.DRIVER ? (
          <>
            <HomeLink to="/trips" title={t('home.tripsTitle')} hint={t('home.tripsHint')} />
            <HomeLink
              to="/driver/ewd"
              title={t('home.driverEwdTitle', { defaultValue: 'Work diary' })}
              hint={t('home.driverEwdHint', {
                defaultValue: 'WORK/REST log · fatigue countdown · roadside inspection PIN',
              })}
            />
            <HomeLink
              to="/driver/schedule"
              title={t('nav.driverSchedule', { defaultValue: 'My roster' })}
              hint={t('home.driverScheduleHint', {
                defaultValue: 'View rostered shifts and submit time-off requests.',
              })}
            />
            <HomeLink
              to="/driver/onboarding"
              title={t('home.driverOnboardingTitle')}
              hint={t('home.driverOnboardingHint')}
            />
          </>
        ) : null}
        {isMarketplace ? (
          <HomeLink
            to="/documents/upload"
            icon={role === AppRole.DRIVER ? DRIVER_DOCS_ICON : undefined}
            title={
              role === AppRole.DRIVER
                ? t('documentsUpload.driverTitle')
                : t('home.documentsUploadTitle')
            }
            hint={
              role === AppRole.DRIVER
                ? t('documentsUpload.driverSubtitle')
                : t('home.documentsUploadHint')
            }
          />
        ) : null}
        <HomeLink to="/account" title={t('home.accountTitle')} hint={t('home.accountHint')} />
      </div>
    </div>
  );
}
