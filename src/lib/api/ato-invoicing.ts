import { http } from '../http';

export type RctiAgreementTemplateDto = {
  id: string;
  version: number;
  title: string;
  bodyText: string;
  isActive: boolean;
  isMandatory: boolean;
  publishedAt: string;
};

export type RctiAgreementAcceptanceDto = {
  id: string;
  companyId: string;
  abn: string;
  legalName: string;
  agreementVersion: number;
  acceptedAt: string;
  acceptedTimezone: string;
  acceptedByEmail: string;
};

export type FinancialDocumentDto = {
  id: string;
  docNumber: string;
  docType:
    | 'SENDER_TAX_INVOICE'
    | 'CARRIER_RCTI'
    | 'CARRIER_PAYMENT_STATEMENT'
    | 'SENDER_ADJUSTMENT_NOTE'
    | 'CARRIER_RCAN'
    | 'CARRIER_CORRECTED_STATEMENT';
  jobId: string;
  recipientRole: 'SENDER' | 'CARRIER';
  issueDate: string;
  amountExGstCents: number;
  gstCents: number;
  amountIncGstCents: number;
  currency: string;
};

export type TparReportDto = {
  reportType: 'TPAR' | 'SERR';
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  run: { id: string; version: number; status: string } | null;
  reconciliation: {
    tparTotalGrossIncGstCents: number;
    totalGstCents: number;
    ledgerCarrierPaymentsCents: number;
    varianceCents: number;
    reconciled: boolean;
  };
  warnings: Array<{
    companyId: string;
    legalName: string;
    abn: string | null;
    issues: string[];
  }>;
  payees: Array<{
    companyId: string;
    abn: string;
    legalName: string;
    totalGrossPaidIncGstCents: number;
    totalGstPaidCents: number;
    paymentCount: number;
  }>;
};

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function getActiveRctiTemplate() {
  return http
    .get<RctiAgreementTemplateDto>('/settlements/rcti/template')
    .then((res) => res.data);
}

export function publishRctiTemplate(input: {
  title?: string;
  bodyText: string;
  isMandatory?: boolean;
}) {
  return http
    .post<RctiAgreementTemplateDto>('/settlements/rcti/template', input)
    .then((res) => res.data);
}

export function acceptRctiAgreement(timezone?: string) {
  return http
    .post<RctiAgreementAcceptanceDto>('/settlements/rcti/accept', { timezone })
    .then((res) => res.data);
}

export function listFinancialDocuments(jobId?: string) {
  return http
    .get<FinancialDocumentDto[]>('/settlements/documents', {
      params: jobId ? { jobId } : undefined,
    })
    .then((res) => res.data);
}

export async function downloadBasCsv(params: {
  year: number;
  quarter?: 1 | 2 | 3 | 4;
  month?: number;
}) {
  const res = await http.get<Blob>('/settlements/reports/bas', {
    params: { ...params, format: 'csv' },
    responseType: 'blob',
  });
  const suffix = params.quarter
    ? `FY${params.year}-Q${params.quarter}`
    : `${params.year}-${String(params.month ?? 1).padStart(2, '0')}`;
  triggerBlobDownload(res.data, `clox-bas-${suffix}.csv`);
}

export async function downloadCarrierStatement(params: {
  fyStartYear?: number;
  year?: number;
  month?: number;
  format: 'csv' | 'pdf';
}) {
  const res = await http.get<Blob>('/settlements/reports/carrier-statement', {
    params,
    responseType: 'blob',
  });
  const suffix = params.fyStartYear
    ? `FY${params.fyStartYear}`
    : `${params.year ?? new Date().getFullYear()}-${String(params.month ?? new Date().getMonth() + 1).padStart(2, '0')}`;
  triggerBlobDownload(res.data, `clox-payout-statement-${suffix}.${params.format}`);
}

export function fetchTparReport(fyStartYear: number, persist = false) {
  return http
    .get<TparReportDto>('/settlements/reports/tpar', {
      params: { fyStartYear, persist: persist ? 'true' : undefined },
    })
    .then((res) => res.data);
}

export async function downloadTparFile(
  fyStartYear: number,
  format: 'csv' | 'detail-csv' | 'pdf',
) {
  const res = await http.get<Blob>('/settlements/reports/tpar', {
    params: { fyStartYear, format },
    responseType: 'blob',
  });
  const ext = format === 'pdf' ? 'pdf' : 'csv';
  const kind = format === 'detail-csv' ? 'detail-' : '';
  triggerBlobDownload(res.data, `clox-tpar-${kind}FY${fyStartYear}.${ext}`);
}

export function lodgeTparRun(runId: string, receiptId: string) {
  return http
    .post<{ id: string; status: string; lodgedAt: string; lodgmentReceiptId: string }>(
      '/settlements/reports/tpar/lodge',
      { runId, receiptId },
    )
    .then((res) => res.data);
}

export async function downloadSerrCsv(year: number, half: 'H1' | 'H2') {
  const res = await http.get<Blob>('/settlements/reports/serr', {
    params: { year, half, format: 'csv', force: 'true' },
    responseType: 'blob',
  });
  triggerBlobDownload(res.data, `clox-serr-${year}-${half}.csv`);
}
