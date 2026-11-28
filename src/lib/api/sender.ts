import { http } from '@/lib/http';
import { createHttpClient, toApiError } from '@/lib/http/client';

const publicHttp = createHttpClient();
publicHttp.interceptors.response.use(
  (r) => r,
  (e) => Promise.reject(toApiError(e)),
);

export type SenderOnboarding = {
  step: string;
  /** ACTIVE company sent back to Payment after mock→live clear. */
  paymentRepairRequired?: boolean;
  user: { id: string; email: string; name: string | null; phone: string | null };
  company: {
    id: string;
    status: string;
    legalName: string;
    tradingName: string | null;
    abn: string | null;
    acn: string | null;
    senderAccountType: 'BUSINESS' | 'INDIVIDUAL' | null;
    invoiceLegalName: string | null;
    invoiceAddressLine1: string | null;
    invoiceSuburb: string | null;
    invoiceState: string | null;
    invoicePostcode: string | null;
    gstRegistered: boolean;
    paymentReady: boolean;
    stripeCustomerId: string | null;
    homeRegionCode: string | null;
  };
  latestCase: {
    id: string;
    status: string;
    caseType: string;
    decisionNote: string | null;
  } | null;
  goNoGo: {
    opsApproved: boolean;
    invoiceComplete: boolean;
    paymentReady: boolean;
    accountActive: boolean;
    /** Create/update DRAFT jobs (blocked only if rejected/suspended). */
    canDraft: boolean;
    /** Live marketplace publish after Ops + invoice. */
    canPublishLive: boolean;
    /** Alias of canPublishLive. */
    canBook: boolean;
  };
  stripeMock: boolean;
};

export function registerSender(payload: {
  email: string;
  name: string;
  phone?: string;
  alternateEmail?: string;
  alternatePhone?: string;
  acceptedTerms: boolean;
  inviteToken?: string;
}) {
  return publicHttp.post('/sender/register', payload).then((r) => r.data);
}

export function getSenderOnboarding() {
  return http.get<SenderOnboarding>('/sender/onboarding').then((r) => r.data);
}

export function updateSenderProfile(payload: Record<string, unknown>) {
  return http.put<SenderOnboarding>('/sender/profile', payload).then((r) => r.data);
}

export function submitSenderVerification(documentIds: string[]) {
  return http
    .post<SenderOnboarding>('/sender/verification/submit', { documentIds })
    .then((r) => r.data);
}

export type SenderPaymentMethodSummary = {
  paymentReady: boolean;
  paymentMethodId: string | null;
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  mock: boolean;
};

export function getSenderPaymentMethod() {
  return http
    .get<SenderPaymentMethodSummary>('/sender/payment/method')
    .then((r) => r.data);
}

export function setupSenderPayment() {
  return http
    .post<{
      customerId: string;
      setupIntentId: string;
      clientSecret: string;
      mock: boolean;
      publishableKey: string | null;
    }>('/sender/payment/setup')
    .then((r) => r.data);
}

export function confirmSenderPayment(paymentMethodId?: string) {
  return http
    .post<SenderOnboarding>('/sender/payment/confirm', { paymentMethodId })
    .then((r) => r.data);
}

export function getBookingEligibility() {
  return http
    .get<{
      canDraft: boolean;
      canPublishLive: boolean;
      canBook: boolean;
      goNoGo: SenderOnboarding['goNoGo'];
      blockers: string[];
      companyStatus: string;
    }>('/sender/booking-eligibility')
    .then((r) => r.data);
}

export type SenderSavedAddress = {
  id: string;
  companyId: string;
  label: string;
  role: 'PICKUP' | 'DROPOFF' | 'BOTH';
  addressLine: string;
  suburb: string;
  state: string;
  postcode: string;
  lat: number | null;
  lng: number | null;
  defaultContactName: string | null;
  defaultContactPhone: string | null;
  defaultContactEmail: string | null;
  isDefaultPickup: boolean;
  createdAt: string;
  updatedAt: string;
};

export type SenderSavedAddressCreateInput = {
  label: string;
  role: 'PICKUP' | 'DROPOFF' | 'BOTH';
  addressLine: string;
  suburb: string;
  state: string;
  postcode: string;
  lat?: number | null;
  lng?: number | null;
  defaultContactName?: string | null;
  defaultContactPhone?: string | null;
  defaultContactEmail?: string | null;
  isDefaultPickup?: boolean;
};

export function listSenderSavedAddresses() {
  return http
    .get<{ items: SenderSavedAddress[] }>('/sender/addresses')
    .then((r) => r.data);
}

export function createSenderSavedAddress(payload: SenderSavedAddressCreateInput) {
  return http.post<SenderSavedAddress>('/sender/addresses', payload).then((r) => r.data);
}

export function deleteSenderSavedAddress(id: string) {
  return http.delete<{ deleted: boolean; id: string }>(`/sender/addresses/${id}`).then((r) => r.data);
}
