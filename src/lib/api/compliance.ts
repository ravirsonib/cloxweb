import { ApiError } from '@/lib/http/client';
import { http } from '@/lib/http';
import { i18n } from '@/lib/i18n';
import { prepareDocumentUploadFile } from '@/lib/prepare-document-upload';
import type { ComplianceDocType } from '@/shared/types';

export type ComplianceCaseListItem = {
  id: string;
  caseType: string;
  status: string;
  createdAt: string;
  company: {
    id: string;
    legalName: string;
    type: string;
    abn: string | null;
    status: string;
    abrStatus?: string | null;
    abrLastCheckedAt?: string | null;
    gstRegistered?: boolean;
    gstEffectiveFrom?: string | null;
    carrierDocMode?: 'RCTI' | 'PAYMENT_STATEMENT' | string | null;
  };
  region: { code: string; name: string } | null;
  documents: Array<{
    id: string;
    docType: string;
    status: string;
    expiresAt: string | null;
    originalFilename: string | null;
    vehicleId?: string | null;
    driverId?: string | null;
  }>;
};

export type ComplianceCaseDocument = {
  id: string;
  docType: string;
  status: string;
  expiresAt: string | null;
  originalFilename: string | null;
  createdAt: string;
  vehicleId?: string | null;
  vehicleUnitId?: string | null;
  vehicleUnitRole?: string | null;
  vehicleUnitLabel?: string | null;
  vehicleRegistration?: string | null;
  vehicleLabel?: string | null;
  vehicleStatus?: string | null;
  driverId?: string | null;
  driverEmail?: string | null;
  driverName?: string | null;
  driverLicenceClass?: string | null;
  driverStatus?: string | null;
  isNewSinceInfoRequest: boolean;
};

export type ComplianceCaseDetail = Omit<ComplianceCaseListItem, 'documents'> & {
  decisionNote: string | null;
  infoRequestedAt: string | null;
  proposedChanges?: Record<string, unknown> | null;
  documents: ComplianceCaseDocument[];
  abrAssist?: {
    configured: boolean;
    abn: string;
    active: boolean | null;
    entityName: string | null;
    abnStatus: string | null;
    gstRegistered?: boolean | null;
    gstEffectiveFrom?: string | null;
    message: string;
  } | null;
};

export function listComplianceCases(params?: {
  status?: string;
  caseType?: string;
  caseTypes?: string[];
  regionCode?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}) {
  return http
    .get<{
      success: boolean;
      data: ComplianceCaseListItem[];
      meta: { page: number; limit: number; total: number; totalPages: number };
    }>('/ops/compliance/cases', {
      params: {
        status: params?.status,
        caseType: params?.caseType,
        caseTypes: params?.caseTypes?.length ? params.caseTypes.join(',') : undefined,
        regionCode: params?.regionCode,
        search: params?.search,
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 20,
      },
      signal: params?.signal,
    })
    .then((r) => r.data);
}

export function getComplianceCase(id: string, options?: { signal?: AbortSignal }) {
  return http
    .get<ComplianceCaseDetail>(`/ops/compliance/cases/${id}`, { signal: options?.signal })
    .then((r) => r.data);
}

export function decideCompliance(
  id: string,
  action: 'approve' | 'reject' | 'request-info' | 'escalate',
  note?: string,
  options?: { driverId?: string; vehicleId?: string; documentId?: string },
) {
  return http
    .post(`/ops/compliance/cases/${id}/${action}`, { note, ...options })
    .then((r) => r.data);
}

export type ComplianceDocumentListItem = {
  id: string;
  companyId: string | null;
  driverId: string | null;
  vehicleId: string | null;
  docType: string;
  status: string;
  mimeType: string | null;
  sizeBytes: number | null;
  originalFilename: string | null;
  contentHash: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** company | fleet | driver — who the document belongs to */
  ownerKind?: 'company' | 'fleet' | 'driver';
  vehicleRegistration?: string | null;
  vehicleLabel?: string | null;
  driverName?: string | null;
  driverEmail?: string | null;
};

export type AbrLookupResult = {
  abn: string;
  configured: boolean;
  valid: boolean;
  entityName: string | null;
  abnStatus: string | null;
  message: string;
};

export function lookupAbn(abn: string) {
  const cleaned = abn.replace(/\s/g, '');
  return http
    .get<AbrLookupResult>('/compliance/abr', { params: { abn: cleaned } })
    .then((r) => r.data);
}

export type VerifyCompanyAbnResponse = {
  lookup: {
    configured: boolean;
    abn: string;
    checksumValid: boolean;
    resultStatus: string;
    active: boolean | null;
    entityName: string | null;
    abnStatus: string | null;
    gstRegistered: boolean | null;
    gstEffectiveFrom: string | null;
    message: string;
  };
  historyId: string | null;
  carrierDocMode: 'RCTI' | 'PAYMENT_STATEMENT' | null;
  gstStatusChanged: 'LOST_GST' | 'GAINED_GST' | null;
  abnCancelled: boolean;
  pendingAbnCheck: boolean;
  manual?: boolean;
};

export function verifyCompanyAbnLive(companyId: string, abn: string) {
  const cleaned = abn.replace(/\s/g, '');
  return http
    .post<VerifyCompanyAbnResponse>(
      '/compliance/abr/verify',
      { abn: cleaned },
      { params: { companyId } },
    )
    .then((r) => r.data);
}

export type ManualAbrVerifyPayload = {
  abn?: string;
  abnActive: boolean;
  gstRegistered: boolean;
  gstEffectiveFrom?: string | null;
  note: string;
};

export function recordManualAbrVerification(
  companyId: string,
  payload: ManualAbrVerifyPayload,
) {
  return http
    .post<VerifyCompanyAbnResponse>(
      `/ops/compliance/companies/${companyId}/abr-manual`,
      payload,
    )
    .then((r) => r.data);
}

export function listDocuments(params: { companyId: string; driverId?: string }) {
  return http
    .get<{ items: ComplianceDocumentListItem[] }>('/documents', { params })
    .then((r) => r.data);
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function createUploadIntent(payload: {
  companyId: string;
  docType: ComplianceDocType;
  originalFilename: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  expiresAt?: string;
  vehicleId?: string;
  vehicleUnitId?: string;
  vehicleUnitRole?: 'POWERED' | 'TRAILER_1' | 'TRAILER_2' | 'TRAILER_3';
  driverId?: string;
}) {
  if (payload.sizeBytes > MAX_UPLOAD_BYTES) {
    return Promise.reject(
      new ApiError(400, i18n.t('errors.fileTooLarge'), { code: 'FILE_TOO_LARGE' }),
    );
  }
  const allowedMime = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
  ]);
  if (!allowedMime.has(payload.mimeType)) {
    return Promise.reject(
      new ApiError(400, i18n.t('errors.unsupportedFileType'), {
        code: 'UNSUPPORTED_FILE_TYPE',
      }),
    );
  }
  return http.post<{
    id: string;
    uploadUrl: string;
    uploadField: string;
    status: string;
  }>('/documents/upload-intent', payload).then((r) => r.data);
}

export function uploadDocumentContent(documentId: string, file: File) {
  const form = new FormData();
  form.append('file', file);
  return http
    .put<{ id: string; status: string; contentHash: string; sizeBytes: number }>(
      `/documents/${documentId}/content`,
      form,
      // Document uploads (RWC / licence / KYB) often exceed the default 30s on mobile.
      { timeout: 120_000 },
    )
    .then((r) => r.data);
}

/**
 * Authenticated blob fetch + open in a new tab.
 * Opens a placeholder tab synchronously (keeps user-gesture) so popup blockers
 * do not swallow the view after the async fetch.
 */
export async function openDocumentContent(documentId: string) {
  const preview = window.open('about:blank', '_blank');
  try {
    const response = await http.get<Blob>(`/documents/${documentId}/content`, {
      responseType: 'blob',
      headers: { Accept: '*/*' },
    });
    const blob = response.data;
    const contentType = String(response.headers['content-type'] ?? '');
    if (contentType.includes('application/json')) {
      const text = await blob.text();
      let detail = text;
      try {
        const parsed = JSON.parse(text) as { detail?: string; title?: string };
        detail = parsed.detail ?? parsed.title ?? text;
      } catch {
        /* keep raw text */
      }
      preview?.close();
      throw new Error(detail || 'Failed to open document');
    }
    const url = URL.createObjectURL(blob);
    if (preview && !preview.closed) {
      preview.location.href = url;
    } else {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return blob;
  } catch (err) {
    preview?.close();
    if (err instanceof ApiError && err.data instanceof Blob) {
      const text = await err.data.text();
      try {
        const parsed = JSON.parse(text) as { detail?: string; title?: string };
        const detail = parsed.detail ?? parsed.title;
        if (typeof detail === 'string' && detail.trim()) {
          throw new Error(detail);
        }
      } catch (parsed) {
        if (parsed instanceof Error && !(parsed instanceof SyntaxError)) {
          throw parsed;
        }
      }
    }
    throw err;
  }
}

export function confirmDocument(documentId: string, contentHash: string) {
  return http
    .post<{ id: string; status: string }>(`/documents/${documentId}/confirm`, { contentHash })
    .then((r) => r.data);
}

export type UploadAndConfirmResult = {
  id: string;
  contentHash: string;
  sizeBytes: number;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  originalFilename: string;
};

/**
 * Single choke-point for compliance document uploads (all roles / mobile+desktop).
 * Compresses camera/gallery images under the 10 MB ceiling before intent+PUT so
 * Safari does not surface oversized uploads as a fake "Network Error".
 */
export async function uploadAndConfirmDocument(input: {
  companyId: string;
  docType: ComplianceDocType;
  file: File;
  vehicleId?: string;
  vehicleUnitId?: string;
  vehicleUnitRole?: 'POWERED' | 'TRAILER_1' | 'TRAILER_2' | 'TRAILER_3';
  driverId?: string;
  expiresAt?: string;
  /** Fallback name stem when the File has no usable name */
  filenameFallback?: string;
}): Promise<UploadAndConfirmResult> {
  const prepared = await prepareDocumentUploadFile(input.file);
  const ext = prepared.mimeType === 'application/pdf' ? 'pdf' : 'jpg';
  const originalFilename =
    prepared.file.name ||
    `${input.filenameFallback ?? 'capture'}.${ext}`;
  const intent = await createUploadIntent({
    companyId: input.companyId,
    docType: input.docType,
    originalFilename,
    mimeType: prepared.mimeType,
    sizeBytes: prepared.file.size,
    vehicleId: input.vehicleId,
    vehicleUnitId: input.vehicleUnitId,
    vehicleUnitRole: input.vehicleUnitRole,
    driverId: input.driverId,
    expiresAt: input.expiresAt,
  });
  const up = await uploadDocumentContent(intent.id, prepared.file);
  await confirmDocument(intent.id, up.contentHash);
  return {
    id: intent.id,
    contentHash: up.contentHash,
    sizeBytes: up.sizeBytes,
    mimeType: prepared.mimeType,
    originalFilename,
  };
}

export function submitCompliance(payload: {
  companyId: string;
  caseType: 'SENDER_KYB' | 'SENDER_KYC' | 'CARRIER_KYB';
  documentIds: string[];
}) {
  return http
    .post<{ id: string; status: string; caseType: string; companyStatus: string }>(
      '/compliance/submit',
      payload,
    )
    .then((r) => r.data);
}
