import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AdminShell } from '@/components/admin-shell';
import { AppBootScreen } from '@/components/app-boot-screen';
import { isIntentionalLogoutRedirect } from '@/lib/auth-session';
import { useAuthStore } from '@/stores/auth-store';
import { AdminRole, AppRole } from '@/shared/types';
import { HomePage } from '@/pages/home-page';
import { AuditPage } from '@/pages/audit-page';
import { LeadDetailPage } from '@/pages/lead-detail-page';
import { AdminJobDetailPage, AdminJobsPage } from '@/pages/admin-jobs-page';
import { CustomersPage } from '@/pages/companies-page';
import { CompanyDetailPage } from '@/pages/company-detail-page';
import { LeadsPage } from '@/pages/leads-page';
import { LoginPage } from '@/pages/login-page';
import { ComplianceCasePage, ComplianceQueuePage } from '@/pages/compliance-pages';
import { DocumentsUploadPage } from '@/pages/documents-upload-page';
import { AccountPage } from '@/pages/account-page';
import { CarrierRegisterPage } from '@/pages/carrier-register-page';
import { CarrierOnboardingPage } from '@/pages/carrier-onboarding-page';
import { CarrierFleetPage } from '@/pages/carrier-fleet-page';
import { CarrierFleetMapPage } from '@/pages/carrier-fleet-map-page';
import { CarrierFleetAnalyticsPage } from '@/pages/carrier-fleet-analytics-page';
import { CarrierDriversPage } from '@/pages/carrier-drivers-page';
import { DriverInvitePage } from '@/pages/driver-invite-page';
import { DriverOnboardingPage } from '@/pages/driver-onboarding-page';
import { AdminInvitePage } from '@/pages/admin-invite-page';
import { PartnerOnboardingPage } from '@/pages/partner-onboarding-page';
import { OpsPartnersPage } from '@/pages/ops-partners-page';
import {
  GrowthInvitePage,
  GrowthPipelinePage,
  MyCarriersPage,
  MySendersPage,
} from '@/pages/growth-pages';
import { JobCreatePage, JobDetailPage, JobEditPage, JobsListPage } from '@/pages/jobs-pages';
import { MarketBoardPage } from '@/pages/market-board-page';
import { CarrierAssignmentsPage } from '@/pages/carrier-assignments-page';
import {
  CarrierExceptionDetailPage,
  CarrierExceptionsPage,
} from '@/pages/carrier-exceptions-page';
import { OpsExceptionsPage } from '@/pages/ops-exceptions-page';
import { OpsDisputeDetailPage, OpsDisputesPage } from '@/pages/ops-disputes-page';
import { OpsTeamDetailPage, OpsTeamPage } from '@/pages/ops-team-page';
import { DriverTripsPage, DriverTripDetailPage } from '@/pages/driver-trips-page';
import { DriverSchedulePage } from '@/pages/driver-schedule-page';
import { DriverEwdPage } from '@/pages/driver-ewd-page';
import { SenderTrackPage } from '@/pages/sender-track-page';
import { SenderRegisterPage } from '@/pages/sender-register-page';
import { GuestJobPage } from '@/pages/guest-job-page';
import { SenderOnboardingPage } from '@/pages/sender-onboarding-page';
import { SurchargesPage } from '@/pages/surcharges-page';
import { PlatformSettingsPage } from '@/pages/platform-settings-page';
import { FinancePage } from '@/pages/finance-page';
import { CarrierEarningsPage } from '@/pages/carrier-earnings-page';
import { SenderSpendPage } from '@/pages/sender-spend-page';
import { PartnerCommissionsPage } from '@/pages/partner-commissions-page';
import { AdminVehicleClassesPage } from '@/pages/admin-vehicle-classes-page';
import { AdminRateFloorPage } from '@/pages/admin-rate-floor-page';
import { RevenueSplitSettingsPage } from '@/pages/revenue-split-settings-page';
import { PartnerPerformancePage } from '@/pages/partner-performance-page';

function ProtectedRoute({ children }: { children: ReactNode }) {
  const accessToken = useAuthStore((state) => state.accessToken);
  const hasHydrated = useAuthStore((state) => state.hasHydrated);
  const location = useLocation();
  // Wait for persist rehydrate so a brief null token does not look like logout.
  if (!hasHydrated) {
    return <AppBootScreen />;
  }
  if (!accessToken) {
    // Intentional sign-out: land on clean /login (do not keep previous page as ?next=).
    // Session expiry / deep-link still uses ?next= so the user can return after OTP.
    if (isIntentionalLogoutRedirect()) {
      return <Navigate to="/login" replace />;
    }
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return children;
}

/** Marketplace routes: wrong role (e.g. Super Admin) → login with switch + return path. */
function RequireRoles({
  roles,
  children,
}: {
  roles: readonly AppRole[];
  children: ReactNode;
}) {
  const role = useAuthStore((s) => s.role);
  const location = useLocation();
  if (!role || !roles.includes(role)) {
    if (isIntentionalLogoutRedirect()) {
      return <Navigate to="/login" replace />;
    }
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}&switch=1`} replace />;
  }
  return children;
}

function SuperOnly({ children }: { children: ReactNode }) {
  const role = useAuthStore((s) => s.role);
  if (role !== AdminRole.SUPER_ADMIN) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function OpsOnly({ children }: { children: ReactNode }) {
  const role = useAuthStore((s) => s.role);
  const ok =
    role === AdminRole.SUPER_ADMIN ||
    role === AdminRole.STATE_MASTER ||
    role === AdminRole.LOCAL_BDE;
  if (!ok) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function LegacyCustomerDetailRedirect() {
  const { id } = useParams();
  return <Navigate to={id ? `/customers/${id}` : '/customers?type=CARRIER'} replace />;
}

function ProtectedShell() {
  return (
    <ProtectedRoute>
      <AdminShell />
    </ProtectedRoute>
  );
}

function ComplianceCaseRoute() {
  const { id } = useParams();
  if (!id) return <Navigate to="/compliance" replace />;
  return <ComplianceCasePage caseId={id} />;
}

function AdminJobParamRedirect() {
  const { id } = useParams();
  return <Navigate to={id ? `/admin-jobs/${id}` : '/admin-jobs'} replace />;
}

export function AppRouter() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register/sender" element={<SenderRegisterPage />} />
      <Route path="/post-job" element={<GuestJobPage />} />
      <Route path="/register/carrier" element={<CarrierRegisterPage />} />
      <Route path="/driver/invite/:token" element={<DriverInvitePage />} />
      <Route path="/admin/invite/:token" element={<AdminInvitePage />} />
      <Route element={<ProtectedShell />}>
        <Route path="/" element={<HomePage />} />
        <Route
          path="/leads"
          element={
            <SuperOnly>
              <LeadsPage />
            </SuperOnly>
          }
        />
        <Route
          path="/leads/:id"
          element={
            <SuperOnly>
              <LeadDetailPage />
            </SuperOnly>
          }
        />
        <Route
          path="/customers"
          element={
            <SuperOnly>
              <CustomersPage />
            </SuperOnly>
          }
        />
        <Route
          path="/customers/:id"
          element={
            <SuperOnly>
              <CompanyDetailPage />
            </SuperOnly>
          }
        />
        {/* Legacy bookmarks → Customers */}
        <Route path="/companies" element={<Navigate to="/customers?type=CARRIER" replace />} />
        <Route path="/companies/:id" element={<LegacyCustomerDetailRedirect />} />
        <Route
          path="/admin-jobs"
          element={
            <SuperOnly>
              <AdminJobsPage />
            </SuperOnly>
          }
        />
        <Route
          path="/admin-jobs/:id"
          element={
            <SuperOnly>
              <AdminJobDetailPage />
            </SuperOnly>
          }
        />
        <Route path="/admin/jobs" element={<Navigate to="/admin-jobs" replace />} />
        <Route path="/admin/jobs/:id" element={<AdminJobParamRedirect />} />
        <Route
          path="/finance"
          element={
            <SuperOnly>
              <FinancePage />
            </SuperOnly>
          }
        />
        <Route
          path="/ops/partners"
          element={
            <SuperOnly>
              <OpsPartnersPage />
            </SuperOnly>
          }
        />
        <Route
          path="/ops/growth"
          element={
            <RequireRoles roles={[AdminRole.LOCAL_BDE, AdminRole.STATE_MASTER, AdminRole.SUPER_ADMIN]}>
              <GrowthPipelinePage />
            </RequireRoles>
          }
        />
        <Route
          path="/ops/commissions"
          element={
            <RequireRoles roles={[AdminRole.LOCAL_BDE, AdminRole.STATE_MASTER, AdminRole.SUPER_ADMIN]}>
              <PartnerCommissionsPage />
            </RequireRoles>
          }
        />
        <Route path="/partner/commissions" element={<Navigate to="/ops/commissions" replace />} />
        <Route
          path="/ops/growth/invite"
          element={
            <RequireRoles roles={[AdminRole.LOCAL_BDE, AdminRole.SUPER_ADMIN]}>
              <GrowthInvitePage />
            </RequireRoles>
          }
        />
        <Route
          path="/ops/my-senders"
          element={
            <RequireRoles roles={[AdminRole.LOCAL_BDE, AdminRole.SUPER_ADMIN]}>
              <MySendersPage />
            </RequireRoles>
          }
        />
        <Route
          path="/ops/my-carriers"
          element={
            <RequireRoles roles={[AdminRole.LOCAL_BDE, AdminRole.SUPER_ADMIN]}>
              <MyCarriersPage />
            </RequireRoles>
          }
        />
        <Route
          path="/partner/onboarding"
          element={
            <RequireRoles roles={[AdminRole.STATE_MASTER, AdminRole.LOCAL_BDE]}>
              <PartnerOnboardingPage />
            </RequireRoles>
          }
        />
        <Route
          path="/audit"
          element={
            <SuperOnly>
              <AuditPage />
            </SuperOnly>
          }
        />
        <Route
          path="/compliance"
          element={
            <OpsOnly>
              <ComplianceQueuePage />
            </OpsOnly>
          }
        />
        <Route
          path="/compliance/:id"
          element={
            <OpsOnly>
              <ComplianceCaseRoute />
            </OpsOnly>
          }
        />
        <Route
          path="/sender/onboarding"
          element={
            <RequireRoles roles={[AppRole.SENDER]}>
              <SenderOnboardingPage />
            </RequireRoles>
          }
        />
        <Route
          path="/carrier/onboarding"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <CarrierOnboardingPage />
            </RequireRoles>
          }
        />
        <Route
          path="/carrier/fleet"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <CarrierFleetPage />
            </RequireRoles>
          }
        />
        <Route
          path="/carrier/fleet/analytics"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <CarrierFleetAnalyticsPage />
            </RequireRoles>
          }
        />
        <Route
          path="/carrier/fleet/live"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <CarrierFleetMapPage />
            </RequireRoles>
          }
        />
        <Route
          path="/carrier/drivers"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <CarrierDriversPage />
            </RequireRoles>
          }
        />
        <Route
          path="/driver/onboarding"
          element={
            <RequireRoles roles={[AppRole.DRIVER]}>
              <DriverOnboardingPage />
            </RequireRoles>
          }
        />
        <Route
          path="/jobs"
          element={
            <RequireRoles roles={[AppRole.SENDER]}>
              <JobsListPage />
            </RequireRoles>
          }
        />
        <Route path="/jobs/new" element={<JobCreatePage />} />
        <Route path="/jobs/:id/edit" element={<JobEditPage />} />
        <Route path="/jobs/:id" element={<JobDetailPage />} />
        <Route
          path="/spend"
          element={
            <RequireRoles roles={[AppRole.SENDER, AdminRole.SUPER_ADMIN]}>
              <SenderSpendPage />
            </RequireRoles>
          }
        />
        <Route path="/sender/spend" element={<Navigate to="/spend" replace />} />
        <Route
          path="/market"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <MarketBoardPage />
            </RequireRoles>
          }
        />
        <Route
          path="/assignments"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <CarrierAssignmentsPage />
            </RequireRoles>
          }
        />
        <Route
          path="/carrier/exceptions"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <CarrierExceptionsPage />
            </RequireRoles>
          }
        />
        <Route
          path="/carrier/exceptions/:id"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY]}>
              <CarrierExceptionDetailPage />
            </RequireRoles>
          }
        />
        <Route
          path="/carrier/earnings"
          element={
            <RequireRoles roles={[AppRole.TRANSPORT_COMPANY, AdminRole.SUPER_ADMIN]}>
              <CarrierEarningsPage />
            </RequireRoles>
          }
        />
        <Route
          path="/ops/exceptions"
          element={
            <RequireRoles roles={[AdminRole.SUPER_ADMIN, AdminRole.STATE_MASTER]}>
              <OpsExceptionsPage />
            </RequireRoles>
          }
        />
        <Route
          path="/ops/disputes"
          element={
            <RequireRoles roles={[AdminRole.SUPER_ADMIN, AdminRole.STATE_MASTER, AdminRole.LOCAL_BDE]}>
              <OpsDisputesPage />
            </RequireRoles>
          }
        />
        <Route
          path="/ops/disputes/:id"
          element={
            <RequireRoles roles={[AdminRole.SUPER_ADMIN, AdminRole.STATE_MASTER, AdminRole.LOCAL_BDE]}>
              <OpsDisputeDetailPage />
            </RequireRoles>
          }
        />
        <Route
          path="/ops/team"
          element={
            <RequireRoles roles={[AdminRole.SUPER_ADMIN, AdminRole.STATE_MASTER]}>
              <OpsTeamPage />
            </RequireRoles>
          }
        />
        <Route
          path="/ops/team/:id"
          element={
            <RequireRoles roles={[AdminRole.SUPER_ADMIN, AdminRole.STATE_MASTER]}>
              <OpsTeamDetailPage />
            </RequireRoles>
          }
        />
        <Route
          path="/trips"
          element={
            <RequireRoles roles={[AppRole.DRIVER]}>
              <DriverTripsPage />
            </RequireRoles>
          }
        />
        <Route
          path="/trips/:tripId"
          element={
            <RequireRoles roles={[AppRole.DRIVER]}>
              <DriverTripDetailPage />
            </RequireRoles>
          }
        />
        <Route
          path="/driver/schedule"
          element={
            <RequireRoles roles={[AppRole.DRIVER]}>
              <DriverSchedulePage />
            </RequireRoles>
          }
        />
        <Route
          path="/driver/ewd"
          element={
            <RequireRoles roles={[AppRole.DRIVER]}>
              <DriverEwdPage />
            </RequireRoles>
          }
        />
        <Route path="/jobs/:jobId/track" element={<SenderTrackPage />} />
        <Route path="/surcharges" element={<SurchargesPage />} />
        <Route
          path="/vehicle-classes"
          element={
            <SuperOnly>
              <AdminVehicleClassesPage />
            </SuperOnly>
          }
        />
        <Route
          path="/admin/vehicle-classes"
          element={<Navigate to="/vehicle-classes" replace />}
        />
        <Route
          path="/rate-floor"
          element={
            <SuperOnly>
              <AdminRateFloorPage />
            </SuperOnly>
          }
        />
        <Route
          path="/admin/rate-floor"
          element={<Navigate to="/rate-floor" replace />}
        />
        <Route
          path="/platform-settings"
          element={
            <SuperOnly>
              <PlatformSettingsPage />
            </SuperOnly>
          }
        />
        <Route
          path="/revenue-split"
          element={
            <SuperOnly>
              <RevenueSplitSettingsPage />
            </SuperOnly>
          }
        />
        <Route
          path="/partner-performance"
          element={
            <SuperOnly>
              <PartnerPerformancePage />
            </SuperOnly>
          }
        />
        <Route
          path="/documents/upload"
          element={
            <RequireRoles
              roles={[AppRole.SENDER, AppRole.TRANSPORT_COMPANY, AppRole.DRIVER]}
            >
              <DocumentsUploadPage />
            </RequireRoles>
          }
        />
        <Route path="/qa/upload" element={<Navigate to="/documents/upload" replace />} />
        <Route path="/account" element={<AccountPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
